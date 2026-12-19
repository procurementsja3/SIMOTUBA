import React, { useState, useMemo, useEffect } from 'react';
import { 
  Truck, 
  Scale, 
  FlaskConical, 
  Warehouse, 
  ShieldCheck, 
  TrendingUp, 
  TrendingDown,
  AlertTriangle, 
  Clock, 
  ArrowRight, 
  CheckCircle2, 
  Calendar, 
  History,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  Search,
  Printer,
  FileText,
  Activity,
  TimerReset,
  Filter,
  Check,
  ChevronRight,
  Trash2,
  X,
  Building2,
  LayoutDashboard,
  Pencil,
  SlidersHorizontal,
  ShieldAlert
} from 'lucide-react';
import { PurchaseOrder, ArrivalSchedule, CoalTransaction, CoalOutgoingRecord, ActiveTab } from '../types/coal';
import { calculateDuration, getOperationalTimeline } from '../utils/timeUtils';
import { resolveTransactionRitInfo, getScheduleRitDetails } from '../utils/ritUtils';
import { formatDisplayTicketNumber } from '../utils/ticketUtils';
import { TransactionTimelineModal } from './TransactionTimelineModal';
import { CoalReceivingHistoricalSection } from './CoalReceivingHistoricalSection';
import { SupplierPerformanceChart } from './SupplierPerformanceChart';
import { StockVsUsageLineChart } from './StockVsUsageLineChart';
import { CycleDurationParetoChart } from './CycleDurationParetoChart';
import { computePoOperationalSummary } from '../utils/poStatusUtils';
import { formatStockpileLocation } from '../utils/stockpileUtils';
import { getLocalTodayDateKey, getEffectiveScheduleStatus } from '../utils/scheduleStatusUtils';
import { normalizeSupplierName } from '../utils/supplierUtils';
import {
  computeRitaseSummary,
  computeVendorRitaseBreakdown,
} from '../utils/ritaseBreakdownUtils';
import {
  StockSafetyConfig,
  UsageWindowMode,
  StockChartPeriodMode,
  DailyBreakdownRange,
  MonthlyBreakdownRange,
  YearlyChartSelection,
  DEFAULT_STOCK_SAFETY_CONFIG,
  loadStockSafetyConfig,
  saveStockSafetyConfig,
  computeStockEndurance,
  buildStockVsUsageSeries,
} from '../utils/stockEnduranceUtils';

interface DashboardOverviewProps {
  purchaseOrders: PurchaseOrder[];
  schedules: ArrivalSchedule[];
  transactions: CoalTransaction[];
  coalOutgoing?: CoalOutgoingRecord[];
  onNavigate: (tab: ActiveTab, filterId?: string) => void;
  onOpenTicket?: (tx: CoalTransaction) => void;
  onCheckInSchedule?: (schedule: ArrivalSchedule) => void;
  onDeleteTransaction?: (txId: string) => void;
  onCreateBackdateTransaction?: (tx: CoalTransaction) => Promise<void> | void;
  defaultOperatorName?: string;
}

export const DashboardOverview: React.FC<DashboardOverviewProps> = ({
  purchaseOrders,
  schedules,
  transactions,
  coalOutgoing = [],
  onNavigate,
  onOpenTicket,
  onCheckInSchedule,
  onDeleteTransaction,
  onCreateBackdateTransaction,
  defaultOperatorName,
}) => {
  // Modal & Expandable State
  const [selectedTimelineTx, setSelectedTimelineTx] = useState<CoalTransaction | null>(null);
  const [deletingTx, setDeletingTx] = useState<CoalTransaction | null>(null);
  const [expandedTxId, setExpandedTxId] = useState<string | null>(null);
  const [isAlertExpanded, setIsAlertExpanded] = useState<boolean>(true);
  const [historyFilter, setHistoryFilter] = useState<'ALL' | 'COMPLETED' | 'IN_PROGRESS'>('ALL');
  const [historySupplierFilter, setHistorySupplierFilter] = useState('');
  // Filter pencarian per kolom header pada tabel Durasi Waktu Riwayat Bongkar
  const [histColPlate, setHistColPlate] = useState('');
  const [histColRit, setHistColRit] = useState('');
  const [histColStatus, setHistColStatus] = useState('');
  const [histColDriver, setHistColDriver] = useState('');
  const [histColPoSupplier, setHistColPoSupplier] = useState('');
  const [histColDate, setHistColDate] = useState('');
  const [histColTimeline, setHistColTimeline] = useState('');
  const [historyPage, setHistoryPage] = useState<number>(1);
  const [cycleVendorFilter, setCycleVendorFilter] = useState<string>('ALL');
  const [isCycleParetoOpen, setIsCycleParetoOpen] = useState<boolean>(false);
  const HISTORY_PAGE_SIZE = 5;

  // Filter khusus untuk tabel Monitoring Outstanding PO & Toleransi (+/- 5%)
  const [toleranceTypeFilter, setToleranceTypeFilter] = useState<'ALL' | 'UNDER_5' | 'WITHIN_5' | 'OVER_5'>('ALL');
  const [toleranceSupplierFilter, setToleranceSupplierFilter] = useState<string>('');
  const [tolerancePage, setTolerancePage] = useState<number>(1);
  const [expandedPoToleranceId, setExpandedPoToleranceId] = useState<string | null>(null);
  const [isAnomalyListExpanded, setIsAnomalyListExpanded] = useState<boolean>(true);
  const TOLERANCE_PAGE_SIZE = 5;
  const MIN_OUTSTANDING_PO_KG = 33000; // Minimal 33.000 Kg (33 Ton / 1 Rit) untuk dihitung ke Sisa Outstanding PO

  const [kpiScope, setKpiScope] = useState<'TODAY' | 'ALL'>('ALL');
  const [isRitasePopupOpen, setIsRitasePopupOpen] = useState<boolean>(false);
  const [isNettoPopupOpen, setIsNettoPopupOpen] = useState<boolean>(false);
  const [isActivePoDetailOpen, setIsActivePoDetailOpen] = useState<boolean>(false);
  const [activePoFilterMode, setActivePoFilterMode] = useState<'ALL' | 'ACTIVE' | 'ON_PROGRESS'>('ALL');

  // Ketahanan Stok (Days of Supply) & Batas Stok Minimum (Safety Stock)
  const [stockSafetyConfig, setStockSafetyConfig] = useState<StockSafetyConfig>(() =>
    loadStockSafetyConfig()
  );
  const [stockChartPeriod, setStockChartPeriod] = useState<StockChartPeriodMode>('DAILY');
  const [stockChartDailyRange, setStockChartDailyRange] = useState<DailyBreakdownRange>('14D');
  const [stockChartMonthlyRange, setStockChartMonthlyRange] = useState<MonthlyBreakdownRange>('3M');
  const [stockChartYearlySelection, setStockChartYearlySelection] =
    useState<YearlyChartSelection>('LATEST');
  const [isSafetyConfigOpen, setIsSafetyConfigOpen] = useState<boolean>(false);
  const [draftSafetyStock, setDraftSafetyStock] = useState<string>(() =>
    String(loadStockSafetyConfig().safetyStockTons)
  );
  const [draftWarningDays, setDraftWarningDays] = useState<string>(() =>
    String(loadStockSafetyConfig().warningDaysThreshold)
  );
  const [draftCriticalDays, setDraftCriticalDays] = useState<string>(() =>
    String(loadStockSafetyConfig().criticalDaysThreshold)
  );
  const [draftManualUsage, setDraftManualUsage] = useState<string>(() =>
    String(loadStockSafetyConfig().manualDailyUsageTons)
  );

  useEffect(() => {
    const syncSafetyConfig = () => {
      const latest = loadStockSafetyConfig();
      setStockSafetyConfig(latest);
      if (!isSafetyConfigOpen) {
        setDraftSafetyStock(String(latest.safetyStockTons));
        setDraftWarningDays(String(latest.warningDaysThreshold));
        setDraftCriticalDays(String(latest.criticalDaysThreshold));
        setDraftManualUsage(String(latest.manualDailyUsageTons));
      }
    };
    window.addEventListener('simotuba_stock_safety_config_updated', syncSafetyConfig);
    window.addEventListener('storage', syncSafetyConfig);
    return () => {
      window.removeEventListener('simotuba_stock_safety_config_updated', syncSafetyConfig);
      window.removeEventListener('storage', syncSafetyConfig);
    };
  }, [isSafetyConfigOpen]);

  const handleOpenSafetyConfig = () => {
    setDraftSafetyStock(String(stockSafetyConfig.safetyStockTons));
    setDraftWarningDays(String(stockSafetyConfig.warningDaysThreshold));
    setDraftCriticalDays(String(stockSafetyConfig.criticalDaysThreshold));
    setDraftManualUsage(String(stockSafetyConfig.manualDailyUsageTons));
    setIsSafetyConfigOpen((prev) => !prev);
  };

  const handleSaveSafetyConfig = (e: React.FormEvent) => {
    e.preventDefault();
    const safetyStockTons = Math.max(0, Number(draftSafetyStock) || 0);
    const criticalDaysThreshold = Math.max(0, Math.round(Number(draftCriticalDays) || 0));
    const warningDaysThreshold = Math.max(
      criticalDaysThreshold + 1,
      Math.round(Number(draftWarningDays) || DEFAULT_STOCK_SAFETY_CONFIG.warningDaysThreshold)
    );
    const manualDailyUsageTons = Math.max(0, Number(draftManualUsage) || 0);

    const nextConfig: StockSafetyConfig = {
      ...stockSafetyConfig,
      safetyStockTons,
      warningDaysThreshold,
      criticalDaysThreshold,
      manualDailyUsageTons,
    };
    setStockSafetyConfig(nextConfig);
    saveStockSafetyConfig(nextConfig);
    setIsSafetyConfigOpen(false);
  };

  const handleResetSafetyConfig = () => {
    const resetConfig: StockSafetyConfig = { ...DEFAULT_STOCK_SAFETY_CONFIG };
    setStockSafetyConfig(resetConfig);
    saveStockSafetyConfig(resetConfig);
    setDraftSafetyStock(String(resetConfig.safetyStockTons));
    setDraftWarningDays(String(resetConfig.warningDaysThreshold));
    setDraftCriticalDays(String(resetConfig.criticalDaysThreshold));
    setDraftManualUsage(String(resetConfig.manualDailyUsageTons));
    setIsSafetyConfigOpen(false);
  };

  const handleChangeUsageWindow = (mode: UsageWindowMode) => {
    const nextConfig: StockSafetyConfig = { ...stockSafetyConfig, usageWindow: mode };
    setStockSafetyConfig(nextConfig);
    saveStockSafetyConfig(nextConfig);
  };

  const activePoOverview = useMemo(() => {
    const summaries = purchaseOrders
      .map((po) => computePoOperationalSummary(po, schedules, transactions))
      .filter((item) => item.isActiveOrOnProgress)
      .sort((a, b) => {
        const timeA = new Date(a.po.createdAt || a.po.contractDate || 0).getTime();
        const timeB = new Date(b.po.createdAt || b.po.contractDate || 0).getTime();
        if (timeA !== timeB) return timeB - timeA;
        return (b.po.id || '').localeCompare(a.po.id || '');
      });

    const activeCount = summaries.filter((item) => item.isActivePo).length;
    const onProgressCount = summaries.filter((item) => item.hasOnProgressDelivery).length;

    return {
      summaries,
      activeCount,
      onProgressCount,
    };
  }, [purchaseOrders, schedules, transactions]);

  const filteredDashboardActivePos = useMemo(() => {
    return activePoOverview.summaries.filter((item) => {
      if (activePoFilterMode === 'ACTIVE') return item.isActivePo;
      if (activePoFilterMode === 'ON_PROGRESS') return item.hasOnProgressDelivery;
      return true;
    });
  }, [activePoOverview.summaries, activePoFilterMode]);

  const isSameLocalDate = (isoString?: string, refDate = new Date()) => {
    if (!isoString) return false;
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return false;
    return (
      d.getFullYear() === refDate.getFullYear() &&
      d.getMonth() === refDate.getMonth() &&
      d.getDate() === refDate.getDate()
    );
  };

  // Compute operational statistics
  const allCompleted = useMemo(
    () => transactions.filter((t) => t.status === 'COMPLETED'),
    [transactions]
  );

  const todayCompletedCount = useMemo(() => {
    const today = new Date();
    return allCompleted.filter((t) => isSameLocalDate(t.gateOutTime || t.gateInTime, today)).length;
  }, [allCompleted]);

  const completedToday = useMemo(() => {
    if (kpiScope === 'ALL') return allCompleted;
    const today = new Date();
    return allCompleted.filter((t) => isSameLocalDate(t.gateOutTime || t.gateInTime, today));
  }, [allCompleted, kpiScope]);

  const ritaseOverview = useMemo(() => computeRitaseSummary(transactions), [transactions]);
  const vendorRitaseBreakdown = useMemo(
    () => computeVendorRitaseBreakdown(transactions, schedules, purchaseOrders, 'ALL'),
    [transactions, schedules, purchaseOrders]
  );
  const totalVendorOnProgressRits = useMemo(
    () => vendorRitaseBreakdown.reduce((acc, v) => acc + v.onProgressTotalRits, 0),
    [vendorRitaseBreakdown]
  );

  const getRealizedTxNettoKg = (curr: CoalTransaction): number => {
    if (typeof curr.nettoWeight === 'number' && curr.nettoWeight > 0) {
      return curr.nettoWeight;
    }
    if (typeof curr.nettoTons === 'number' && curr.nettoTons > 0) {
      return Math.round(curr.nettoTons * 1000);
    }
    if (curr.grossWeight && curr.tareWeight && curr.grossWeight > curr.tareWeight) {
      return curr.grossWeight - curr.tareWeight;
    }
    return 0;
  };

  const totalKgRealized = useMemo(() => {
    return completedToday.reduce((acc, curr) => acc + getRealizedTxNettoKg(curr), 0);
  }, [completedToday]);

  const vendorNettoBreakdown = useMemo(() => {
    const map = new Map<
      string,
      {
        vendorName: string;
        totalKg: number;
        truckCount: number;
        poNumbers: Set<string>;
      }
    >();

    completedToday.forEach((tx) => {
      const vendorName = normalizeSupplierName(tx.supplierName) || 'Tidak Disebutkan';
      const key = vendorName.toUpperCase();
      const entry = map.get(key) || {
        vendorName,
        totalKg: 0,
        truckCount: 0,
        poNumbers: new Set<string>(),
      };
      entry.totalKg += getRealizedTxNettoKg(tx);
      entry.truckCount += 1;
      if (tx.poNumber && tx.poNumber.trim()) {
        entry.poNumbers.add(tx.poNumber.trim());
      }
      map.set(key, entry);
    });

    return Array.from(map.values())
      .map((entry) => ({
        vendorName: entry.vendorName,
        totalKg: entry.totalKg,
        totalTons: entry.totalKg / 1000,
        truckCount: entry.truckCount,
        avgKgPerTruck: entry.truckCount > 0 ? Math.round(entry.totalKg / entry.truckCount) : 0,
        sharePct: totalKgRealized > 0 ? (entry.totalKg / totalKgRealized) * 100 : 0,
        poNumbers: Array.from(entry.poNumbers).sort((a, b) => a.localeCompare(b, 'id-ID')),
      }))
      .sort((a, b) => b.totalKg - a.totalKg || a.vendorName.localeCompare(b.vendorName, 'id-ID'));
  }, [completedToday, totalKgRealized]);

  // Sinkronisasi KPI Total Pengeluaran & Estimasi Saldo Stok dari data Operasional Pengeluaran Batubara
  const outgoingStats = useMemo(() => {
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    const getOutgoingKg = (r: CoalOutgoingRecord) => {
      if (typeof r.quantityKg === 'number' && Number.isFinite(r.quantityKg) && r.quantityKg > 0) {
        return r.quantityKg;
      }
      if (typeof r.quantityTons === 'number' && Number.isFinite(r.quantityTons) && r.quantityTons > 0) {
        return Math.round(r.quantityTons * 1000);
      }
      return 0;
    };

    const todayRecords = coalOutgoing.filter((r) => r.date === todayStr);
    const scopedRecords = kpiScope === 'TODAY' ? todayRecords : coalOutgoing;

    const scopedKg = scopedRecords.reduce((acc, r) => acc + getOutgoingKg(r), 0);
    const totalAllOutgoingKg = coalOutgoing.reduce((acc, r) => acc + getOutgoingKg(r), 0);

    const totalAllIncomingKg = allCompleted.reduce((acc, curr) => {
      if (typeof curr.nettoWeight === 'number' && curr.nettoWeight > 0) return acc + curr.nettoWeight;
      if (typeof curr.nettoTons === 'number' && curr.nettoTons > 0) return acc + Math.round(curr.nettoTons * 1000);
      if (curr.grossWeight && curr.tareWeight && curr.grossWeight > curr.tareWeight) {
        return acc + (curr.grossWeight - curr.tareWeight);
      }
      return acc;
    }, 0);

    const estimatedStockBalanceKg = totalAllIncomingKg - totalAllOutgoingKg;

    return {
      scopedCount: scopedRecords.length,
      scopedKg,
      scopedTons: scopedKg / 1000,
      totalAllCount: coalOutgoing.length,
      totalAllOutgoingKg,
      totalAllOutgoingTons: totalAllOutgoingKg / 1000,
      totalAllIncomingKg,
      totalAllIncomingTons: totalAllIncomingKg / 1000,
      estimatedStockBalanceKg,
      estimatedStockBalanceTons: estimatedStockBalanceKg / 1000,
    };
  }, [coalOutgoing, kpiScope, allCompleted]);

  const remainingActivePoTons = useMemo(() => {
    const totalRemainingKg = activePoOverview.summaries.reduce(
      (acc, item) => acc + (item.remainingKg >= MIN_OUTSTANDING_PO_KG ? item.remainingKg : 0),
      0
    );
    return Number((totalRemainingKg / 1000).toFixed(2));
  }, [activePoOverview.summaries]);

  const stockEndurance = useMemo(
    () =>
      computeStockEndurance(
        outgoingStats.estimatedStockBalanceTons,
        coalOutgoing,
        remainingActivePoTons,
        stockSafetyConfig
      ),
    [outgoingStats.estimatedStockBalanceTons, coalOutgoing, remainingActivePoTons, stockSafetyConfig]
  );

  const stockVsUsageSeries = useMemo(
    () =>
      buildStockVsUsageSeries(
        allCompleted,
        coalOutgoing,
        stockSafetyConfig.usageWindow,
        stockSafetyConfig.safetyStockTons,
        stockChartPeriod,
        stockChartMonthlyRange,
        stockChartYearlySelection,
        stockChartDailyRange
      ),
    [
      allCompleted,
      coalOutgoing,
      stockSafetyConfig.usageWindow,
      stockSafetyConfig.safetyStockTons,
      stockChartPeriod,
      stockChartMonthlyRange,
      stockChartYearlySelection,
      stockChartDailyRange,
    ]
  );

  const validCalorieList = completedToday
    .filter((t) => t.labResults?.calorieGAR && t.labResults.calorieGAR > 0)
    .map((t) => t.labResults!.calorieGAR);
  const avgCalorie = validCalorieList.length > 0
    ? Math.round(validCalorieList.reduce((a, b) => a + b, 0) / validCalorieList.length)
    : 0;

  // Pipeline Counts (sinkron otomatis dengan Filter Status Jadwal Pengiriman)
  const [scheduleTodayDateKey, setScheduleTodayDateKey] = useState<string>(() => getLocalTodayDateKey());
  useEffect(() => {
    const timer = window.setInterval(() => {
      const currentKey = getLocalTodayDateKey();
      setScheduleTodayDateKey((prev) => (prev === currentKey ? prev : currentKey));
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const { scheduleOnProgressCount, scheduleWaitProgressCount } = useMemo(() => {
    let onProgress = 0;
    let waitProgress = 0;
    schedules.forEach((s) => {
      const eff = getEffectiveScheduleStatus(s, transactions, scheduleTodayDateKey);
      if (eff === 'ON_WAY') onProgress += 1;
      else if (eff === 'SCHEDULED') waitProgress += 1;
    });
    return {
      scheduleOnProgressCount: onProgress,
      scheduleWaitProgressCount: waitProgress,
    };
  }, [schedules, transactions, scheduleTodayDateKey]);

  // Notifikasi Keterlambatan: Jadwal yang seharusnya ada kiriman namun belum ada kedatangan di Pos Security
  const overdueDeliveryAlerts = useMemo(() => {
    const today = new Date();
    const todayYear = today.getFullYear();
    const todayMonth = today.getMonth();
    const todayDate = today.getDate();
    const todayMid = new Date(todayYear, todayMonth, todayDate).getTime();

    // Set of scheduleIds that already checked in at Security
    const arrivedScheduleIds = new Set<string>();
    transactions.forEach((tx) => {
      if (tx.scheduleId) arrivedScheduleIds.add(tx.scheduleId);
    });

    return schedules
      .filter((s) => {
        // Exclude cancelled or schedules that have already arrived / entered operational flow
        if (s.status !== 'SCHEDULED' && s.status !== 'ON_WAY' && s.status !== 'OVERDUE') return false;
        // Exclude if already in transactions
        if (arrivedScheduleIds.has(s.id)) return false;

        // Parse ETA Date
        const dateStr = s.etaDateTime ? (s.etaDateTime.includes('T') ? s.etaDateTime.split('T')[0] : s.etaDateTime.slice(0, 10)) : '';
        if (!dateStr) return false;

        const parts = dateStr.split('-');
        if (parts.length === 3) {
          const schTime = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])).getTime();
          // Condition: scheduled date is today or in the past (seharusnya sudah ada kiriman)
          return schTime <= todayMid;
        }
        return false;
      })
      .map((s) => {
        const dateStr = s.etaDateTime ? (s.etaDateTime.includes('T') ? s.etaDateTime.split('T')[0] : s.etaDateTime.slice(0, 10)) : '';
        const parts = dateStr.split('-');
        const schDate = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
        const diffMs = todayMid - schDate.getTime();
        const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
        const ritInfo = getScheduleRitDetails(s, schedules);

        const samePoSameDateSchedules = schedules
          .filter((other) => {
            if (other.status === 'CANCELLED') return false;
            if (other.poId !== s.poId) return false;
            const otherDate = other.etaDateTime
              ? other.etaDateTime.includes('T')
                ? other.etaDateTime.split('T')[0]
                : other.etaDateTime.slice(0, 10)
              : '';
            return otherDate === dateStr;
          })
          .sort((a, b) => {
            const ritA = getScheduleRitDetails(a, schedules).ritNumber;
            const ritB = getScheduleRitDetails(b, schedules).ritNumber;
            if (ritA !== ritB) return ritA - ritB;
            return (a.id || '').localeCompare(b.id || '');
          });

        const dailyIdx = samePoSameDateSchedules.findIndex((other) => other.id === s.id);
        const dailyRitIndex = dailyIdx >= 0 ? dailyIdx + 1 : 1;
        const dailyRitTotal = Math.max(1, samePoSameDateSchedules.length);

        return {
          ...s,
          diffDays,
          isToday: diffDays === 0,
          isOverdue: diffDays > 0,
          formattedEtaDate: `${String(schDate.getDate()).padStart(2, '0')}/${String(schDate.getMonth() + 1).padStart(2, '0')}/${schDate.getFullYear()}`,
          ritInfo,
          dailyRitIndex,
          dailyRitTotal,
        };
      })
      .sort((a, b) => {
        if (b.diffDays !== a.diffDays) return b.diffDays - a.diffDays;
        const poCmp = (a.poNumber || '').localeCompare(b.poNumber || '');
        if (poCmp !== 0) return poCmp;
        return a.ritInfo.ritNumber - b.ritInfo.ritNumber;
      });
  }, [schedules, transactions]);

  const overdueDaysCount = useMemo(() => {
    return overdueDeliveryAlerts.filter((a) => a.isOverdue).length;
  }, [overdueDeliveryAlerts]);

  const todayDueCount = useMemo(() => {
    return overdueDeliveryAlerts.filter((a) => a.isToday).length;
  }, [overdueDeliveryAlerts]);

  // Trucks currently inside the terminal
  const activeTrucksInside = useMemo(
    () => transactions.filter((t) => t.status !== 'COMPLETED' && t.status !== 'REJECTED'),
    [transactions]
  );

  // Monitoring Outstanding PO & Toleransi (+/- 5%): Akumulasi Netto Timbang Aktual vs QTY PO Keseluruhan
  const poOutstandingToleranceList = useMemo(() => {
    const DEFAULT_TOLERANCE_PCT = 5;

    const getTxActualNettoKg = (tx: CoalTransaction): number => {
      if (typeof tx.nettoWeight === 'number' && tx.nettoWeight > 0) return tx.nettoWeight;
      if (tx.grossWeight && tx.tareWeight && tx.grossWeight > tx.tareWeight) {
        return tx.grossWeight - tx.tareWeight;
      }
      return (tx.nettoTons || 0) * 1000;
    };

    return purchaseOrders
      .map((po) => {
        const targetQtyKg = Number(po.targetTonnage || 0);
        const tolPct =
          Number(po.tolerancePercentage) > 0 ? Number(po.tolerancePercentage) : DEFAULT_TOLERANCE_PCT;
        const minAllowedKg = targetQtyKg * (1 - tolPct / 100);
        const maxAllowedKg = targetQtyKg * (1 + tolPct / 100);

        const normPoNum = (po.poNumber || '').trim().toLowerCase();

        // Ambil seluruh transaksi non-REJECTED milik PO ini yang sudah memiliki Netto timbang aktual
        const matchedReceiptsRaw = transactions
          .filter((tx) => {
            if (tx.status === 'REJECTED') return false;
            const samePo =
              (po.id && tx.poId === po.id) ||
              (Boolean(normPoNum) && (tx.poNumber || '').trim().toLowerCase() === normPoNum);
            if (!samePo) return false;
            return getTxActualNettoKg(tx) > 0;
          })
          .sort(
            (a, b) =>
              new Date(a.gateInTime || a.weighOutTime || 0).getTime() -
              new Date(b.gateInTime || b.weighOutTime || 0).getTime()
          );

        let runningNettoKg = 0;
        const receiptsChronological = matchedReceiptsRaw.map((tx) => {
          const nettoKg = getTxActualNettoKg(tx);
          runningNettoKg += nettoKg;
          const remainingAfterKg = targetQtyKg - runningNettoKg;
          const remainingAfterPct = targetQtyKg > 0 ? (remainingAfterKg / targetQtyKg) * 100 : 0;
          const ritInfo = resolveTransactionRitInfo(tx, transactions, schedules);
          return {
            tx,
            nettoKg,
            cumulativeNettoKg: runningNettoKg,
            remainingAfterKg,
            remainingAfterPct,
            ritInfo,
          };
        });

        const receiptsNewestFirst = [...receiptsChronological].reverse();

        const actualNettoKg =
          receiptsChronological.length > 0
            ? runningNettoKg
            : Math.max(0, Number(po.receivedTonnage || 0));

        const remainingKg = targetQtyKg - actualNettoKg; // > 0 berarti masih kurang/outstanding; < 0 berarti melebihi QTY PO
        const varianceKg = actualNettoKg - targetQtyKg;  // negatif = kurang dari PO; positif = lebih dari PO
        const realizationPct = targetQtyKg > 0 ? (actualNettoKg / targetQtyKg) * 100 : 0;
        const variancePct = targetQtyKg > 0 ? (varianceKg / targetQtyKg) * 100 : 0;

        let toleranceBand: 'UNDER_5' | 'WITHIN_5' | 'OVER_5' = 'UNDER_5';
        if (targetQtyKg > 0) {
          if (variancePct > tolPct) {
            toleranceBand = 'OVER_5';
          } else if (Math.abs(variancePct) <= tolPct) {
            toleranceBand = 'WITHIN_5';
          } else {
            toleranceBand = 'UNDER_5';
          }
        }

        const needToMinTolKg = Math.max(0, minAllowedKg - actualNettoKg);
        const excessOverMaxTolKg = Math.max(0, actualNettoKg - maxAllowedKg);
        const excessOverMaxTolPct = Math.max(0, variancePct - tolPct);

        const scheduledRitCount = schedules.filter((s) => {
          if (s.status === 'CANCELLED') return false;
          if (po.id && s.poId === po.id) return true;
          return Boolean(normPoNum) && (s.poNumber || '').trim().toLowerCase() === normPoNum;
        }).length;

        const poSupNorm = normalizeSupplierName(po.supplierName).toUpperCase();
        const completedExitTxs = transactions.filter((tx) => {
          if (tx.status !== 'COMPLETED') return false;
          const tSup = normalizeSupplierName(tx.supplierName).toUpperCase();
          if (po.id && tx.poId === po.id) {
            return !poSupNorm || !tSup || tSup === poSupNorm;
          }
          const tPoNum = (tx.poNumber || '').trim().toLowerCase();
          return Boolean(
            normPoNum && tPoNum === normPoNum && (!poSupNorm || !tSup || tSup === poSupNorm)
          );
        });
        const completedExitRitCount = completedExitTxs.length;
        const completedExitNettoKg = completedExitTxs.reduce(
          (sum, tx) => sum + getTxActualNettoKg(tx),
          0
        );

        const lastDeliveryIso =
          receiptsNewestFirst[0]?.tx.gateInTime || receiptsNewestFirst[0]?.tx.weighOutTime || '';

        return {
          po,
          targetQtyKg,
          tolPct,
          minAllowedKg,
          maxAllowedKg,
          actualNettoKg,
          remainingKg,
          varianceKg,
          realizationPct,
          variancePct,
          toleranceBand,
          needToMinTolKg,
          excessOverMaxTolKg,
          excessOverMaxTolPct,
          receivedRitCount: receiptsChronological.length,
          scheduledRitCount,
          completedExitRitCount,
          completedExitNettoKg,
          lastDeliveryIso,
          receipts: receiptsNewestFirst,
        };
      })
      .sort((a, b) => {
        // Urutkan 5 data teratas berdasarkan aktivitas/tanggal PO terbaru terlebih dahulu
        const timeA = new Date(a.lastDeliveryIso || a.po.createdAt || a.po.contractDate || 0).getTime();
        const timeB = new Date(b.lastDeliveryIso || b.po.createdAt || b.po.contractDate || 0).getTime();
        if (timeB !== timeA) {
          return timeB - timeA;
        }
        const priority: Record<'OVER_5' | 'UNDER_5' | 'WITHIN_5', number> = {
          OVER_5: 0,
          UNDER_5: 1,
          WITHIN_5: 2,
        };
        if (priority[a.toleranceBand] !== priority[b.toleranceBand]) {
          return priority[a.toleranceBand] - priority[b.toleranceBand];
        }
        return (b.po.poNumber || '').localeCompare(a.po.poNumber || '', 'id');
      });
  }, [purchaseOrders, transactions, schedules]);

  const toleranceSupplierOptions = useMemo(() => {
    const set = new Set<string>();
    poOutstandingToleranceList.forEach((item) => {
      const name = (item.po.supplierName || '').trim();
      if (name) set.add(name);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [poOutstandingToleranceList]);

  const filteredPoToleranceList = useMemo(() => {
    return poOutstandingToleranceList.filter((item) => {
      if (toleranceTypeFilter !== 'ALL' && item.toleranceBand !== toleranceTypeFilter) {
        return false;
      }
      if (
        toleranceSupplierFilter &&
        (item.po.supplierName || '').trim() !== toleranceSupplierFilter
      ) {
        return false;
      }
      return true;
    });
  }, [poOutstandingToleranceList, toleranceTypeFilter, toleranceSupplierFilter]);

  useEffect(() => {
    setTolerancePage(1);
  }, [toleranceTypeFilter, toleranceSupplierFilter, poOutstandingToleranceList.length]);

  const toleranceTotalPages = Math.max(
    1,
    Math.ceil(filteredPoToleranceList.length / TOLERANCE_PAGE_SIZE)
  );
  const safeTolerancePage = Math.min(tolerancePage, toleranceTotalPages);
  const toleranceStartIndex = (safeTolerancePage - 1) * TOLERANCE_PAGE_SIZE;
  const toleranceEndIndex = Math.min(
    toleranceStartIndex + TOLERANCE_PAGE_SIZE,
    filteredPoToleranceList.length
  );
  const paginatedPoToleranceList = useMemo(
    () => filteredPoToleranceList.slice(toleranceStartIndex, toleranceEndIndex),
    [filteredPoToleranceList, toleranceStartIndex, toleranceEndIndex]
  );

  const poToleranceStats = useMemo(() => {
    const totalTargetKg = poOutstandingToleranceList.reduce((sum, i) => sum + i.targetQtyKg, 0);
    const totalActualNettoKg = poOutstandingToleranceList.reduce((sum, i) => sum + i.actualNettoKg, 0);
    // Hanya sisa PO >= 33.000 Kg (33 Ton / 1 Rit) yang dihitung ke total Sisa Outstanding PO Dashboard
    const totalOutstandingKg = poOutstandingToleranceList.reduce(
      (sum, i) => sum + (i.remainingKg >= MIN_OUTSTANDING_PO_KG ? i.remainingKg : 0),
      0
    );
    const totalEstimatedRits = poOutstandingToleranceList.reduce(
      (sum, i) =>
        sum +
        (i.remainingKg >= MIN_OUTSTANDING_PO_KG
          ? Math.floor(i.remainingKg / MIN_OUTSTANDING_PO_KG)
          : 0),
      0
    );
    const excludedSmallRemainingCount = poOutstandingToleranceList.filter(
      (i) => i.remainingKg > 0 && i.remainingKg < MIN_OUTSTANDING_PO_KG
    ).length;
    const under5Count = poOutstandingToleranceList.filter((i) => i.toleranceBand === 'UNDER_5').length;
    const within5Count = poOutstandingToleranceList.filter((i) => i.toleranceBand === 'WITHIN_5').length;
    const over5Count = poOutstandingToleranceList.filter((i) => i.toleranceBand === 'OVER_5').length;
    const overallPct = totalTargetKg > 0 ? (totalActualNettoKg / totalTargetKg) * 100 : 0;
    return {
      totalTargetKg,
      totalActualNettoKg,
      totalOutstandingKg,
      totalEstimatedRits,
      excludedSmallRemainingCount,
      under5Count,
      within5Count,
      over5Count,
      overallPct,
    };
  }, [poOutstandingToleranceList]);

  const registeredCycleVendors = useMemo(() => {
    const vendorMap = new Map<string, { name: string; count: number }>();

    const ensureVendor = (rawName?: string | null) => {
      const normalized = normalizeSupplierName(rawName);
      if (!normalized) return null;
      const key = normalized.toUpperCase();
      if (!vendorMap.has(key)) {
        vendorMap.set(key, { name: normalized, count: 0 });
      }
      return vendorMap.get(key)!;
    };

    purchaseOrders.forEach((po) => ensureVendor(po.supplierName));
    schedules.forEach((sch) => ensureVendor(sch.supplierName));
    transactions.forEach((tx) => ensureVendor(tx.supplierName));

    completedToday.forEach((tx) => {
      const entry = ensureVendor(tx.supplierName);
      if (entry) entry.count += 1;
    });

    return Array.from(vendorMap.entries())
      .map(([key, val]) => ({ key, name: val.name, count: val.count }))
      .sort((a, b) => a.name.localeCompare(b.name, 'id'));
  }, [purchaseOrders, schedules, transactions, completedToday]);

  const filteredCycleCompleted = useMemo(() => {
    if (cycleVendorFilter === 'ALL') return completedToday;
    return completedToday.filter(
      (tx) => normalizeSupplierName(tx.supplierName).toUpperCase() === cycleVendorFilter
    );
  }, [completedToday, cycleVendorFilter]);

  const selectedCycleVendorLabel = useMemo(() => {
    if (cycleVendorFilter === 'ALL') return '';
    return (
      registeredCycleVendors.find((v) => v.key === cycleVendorFilter)?.name || cycleVendorFilter
    );
  }, [cycleVendorFilter, registeredCycleVendors]);

  // Compute sub-process averages across completed transactions (QC-PA excluded from process duration)
  const subProcessAverages = useMemo(() => {
    const stageShortLabels = ['Gate In', 'Timbang In', 'Bongkar', 'Timbang Out', 'Gate Out'];
    const formatCompactDateTime = (iso?: string) => {
      if (!iso) return '-';
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return iso;
      const dd = String(d.getDate()).padStart(2, '0');
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const hh = String(d.getHours()).padStart(2, '0');
      const min = String(d.getMinutes()).padStart(2, '0');
      return `${dd}/${mm} ${hh}:${min}`;
    };

    type AnomalousItem = {
      tx: CoalTransaction;
      ritCategory: string;
      stageTimes: { label: string; display: string; isInverted: boolean }[];
      issues: string[];
    };

    if (filteredCycleCompleted.length === 0) {
      return {
        avgGateInToWeighIn: null as number | null,
        avgWeighInToUnloading: null as number | null,
        avgUnloadingToWeighOut: null as number | null,
        avgWeighOutToGateOut: null as number | null,
        avgTotalCycleMinutes: null as number | null,
        minTotalMinutes: null as number | null,
        maxTotalMinutes: null as number | null,
        avgTotalCycleHours: 0,
        count: 0,
        count1: 0,
        count2: 0,
        count3: 0,
        count4: 0,
        anomalousCount: 0,
        anomalousTransactions: [] as AnomalousItem[],
      };
    }

    let sumSec1 = 0;
    let sumSec2 = 0;
    let sumSec3 = 0;
    let sumSec4 = 0;
    let sumTotalSec = 0;
    let count1 = 0;
    let count2 = 0;
    let count3 = 0;
    let count4 = 0;
    let countTotal = 0;
    let minTotalSec = Infinity;
    let maxTotalSec = 0;
    const anomalousTransactions: AnomalousItem[] = [];

    filteredCycleCompleted.forEach((tx) => {
      const { checkpoints, totalDuration } = getOperationalTimeline(tx);
      const cp1 = checkpoints[1];
      const cp2 = checkpoints[2];
      const cp3 = checkpoints[3];
      const cp4 = checkpoints[4];

      const issues: string[] = [];
      checkpoints.forEach((cp, idx) => {
        if (idx > 0 && cp.isInverted) {
          const prevCp = checkpoints[idx - 1];
          issues.push(
            `${stageShortLabels[idx]} (${formatCompactDateTime(cp.timestamp)}) < ${stageShortLabels[idx - 1]} (${formatCompactDateTime(prevCp?.timestamp)})`
          );
        }
      });

      if (issues.length > 0) {
        const ritInfo = resolveTransactionRitInfo(tx, transactions, schedules);
        anomalousTransactions.push({
          tx,
          ritCategory: ritInfo.ritCategory,
          stageTimes: checkpoints.map((cp, idx) => ({
            label: stageShortLabels[idx],
            display: formatCompactDateTime(cp.timestamp),
            isInverted: Boolean(cp.isInverted),
          })),
          issues,
        });
      }

      if (cp1?.status === 'COMPLETED' && cp1.hasDirectPrevious && !cp1.isInverted) {
        sumSec1 += cp1.durationSecondsFromPrevious ?? (cp1.durationMinutesFromPrevious || 0) * 60;
        count1 += 1;
      }
      if (cp2?.status === 'COMPLETED' && cp2.hasDirectPrevious && !cp2.isInverted) {
        sumSec2 += cp2.durationSecondsFromPrevious ?? (cp2.durationMinutesFromPrevious || 0) * 60;
        count2 += 1;
      }
      if (cp3?.status === 'COMPLETED' && cp3.hasDirectPrevious && !cp3.isInverted) {
        sumSec3 += cp3.durationSecondsFromPrevious ?? (cp3.durationMinutesFromPrevious || 0) * 60;
        count3 += 1;
      }
      if (cp4?.status === 'COMPLETED' && cp4.hasDirectPrevious && !cp4.isInverted) {
        sumSec4 += cp4.durationSecondsFromPrevious ?? (cp4.durationMinutesFromPrevious || 0) * 60;
        count4 += 1;
      }

      if (tx.gateInTime && tx.gateOutTime && (totalDuration.totalSeconds || 0) > 0) {
        const totSec = totalDuration.totalSeconds;
        sumTotalSec += totSec;
        countTotal += 1;
        if (totSec < minTotalSec) minTotalSec = totSec;
        if (totSec > maxTotalSec) maxTotalSec = totSec;
      }
    });

    const avgSecTotal = countTotal > 0 ? sumTotalSec / countTotal : 0;

    return {
      avgGateInToWeighIn: count1 > 0 ? Math.round(sumSec1 / count1 / 60) : null,
      avgWeighInToUnloading: count2 > 0 ? Math.round(sumSec2 / count2 / 60) : null,
      avgUnloadingToWeighOut: count3 > 0 ? Math.round(sumSec3 / count3 / 60) : null,
      avgWeighOutToGateOut: count4 > 0 ? Math.round(sumSec4 / count4 / 60) : null,
      avgTotalCycleMinutes: countTotal > 0 ? Math.round(avgSecTotal / 60) : null,
      minTotalMinutes: countTotal > 0 && Number.isFinite(minTotalSec) ? Math.round(minTotalSec / 60) : null,
      maxTotalMinutes: countTotal > 0 ? Math.round(maxTotalSec / 60) : null,
      avgTotalCycleHours: Number((avgSecTotal / 3600).toFixed(2)),
      count: countTotal,
      count1,
      count2,
      count3,
      count4,
      anomalousCount: anomalousTransactions.length,
      anomalousTransactions,
    };
  }, [filteredCycleCompleted, transactions, schedules]);

  // Base filter (status) before supplier dropdown filter
  const baseFilteredHistoryTrucks = useMemo(() => {
    return transactions.filter((t) => {
      if (historyFilter === 'COMPLETED' && t.status !== 'COMPLETED') return false;
      if (historyFilter === 'IN_PROGRESS' && (t.status === 'COMPLETED' || t.status === 'REJECTED')) return false;
      return true;
    });
  }, [transactions, historyFilter]);

  // Registered supplier dropdown options (dari PO, Jadwal, dan Transaksi terdaftar)
  const registeredHistorySuppliers = useMemo(() => {
    const countMap = new Map<string, number>();

    purchaseOrders.forEach((po) => {
      const name = (po.supplierName || '').trim();
      if (name && !countMap.has(name)) {
        countMap.set(name, 0);
      }
    });

    schedules.forEach((sch) => {
      const name = (sch.supplierName || '').trim();
      if (name && !countMap.has(name)) {
        countMap.set(name, 0);
      }
    });

    transactions.forEach((t) => {
      const name = (t.supplierName || '').trim();
      if (name && !countMap.has(name)) {
        countMap.set(name, 0);
      }
    });

    baseFilteredHistoryTrucks.forEach((t) => {
      const name = (t.supplierName || '').trim();
      if (name) {
        countMap.set(name, (countMap.get(name) || 0) + 1);
      }
    });

    return Array.from(countMap.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name, 'id'));
  }, [purchaseOrders, schedules, transactions, baseFilteredHistoryTrucks]);

  const isAnyHistoryColFilterActive = Boolean(
    histColPlate ||
      histColRit ||
      histColStatus ||
      histColDriver ||
      histColPoSupplier ||
      histColDate ||
      histColTimeline
  );

  const handleResetHistoryColFilters = () => {
    setHistColPlate('');
    setHistColRit('');
    setHistColStatus('');
    setHistColDriver('');
    setHistColPoSupplier('');
    setHistColDate('');
    setHistColTimeline('');
  };

  // Filter list for the history section (termasuk filter dropdown supplier & filter per kolom)
  const filteredHistoryTrucks = useMemo(() => {
    return baseFilteredHistoryTrucks.filter((t) => {
      if (historySupplierFilter && (t.supplierName || '').trim() !== historySupplierFilter) {
        return false;
      }
      if (histColPlate.trim()) {
        const q = histColPlate.toLowerCase().trim();
        if (!(t.vehiclePlate || '').toLowerCase().includes(q)) return false;
      }
      if (histColRit.trim()) {
        const q = histColRit.toLowerCase().trim();
        const ritInfo = resolveTransactionRitInfo(t, transactions, schedules);
        const combined = `${ritInfo.ritCategory} ${ritInfo.ritRemarks}`.toLowerCase();
        if (!combined.includes(q)) return false;
      }
      if (histColStatus) {
        if (histColStatus === 'BONGKAR') {
          if (t.status !== 'BONGKAR' && t.status !== 'QC_CHECK') return false;
        } else if (t.status !== histColStatus) {
          return false;
        }
      }
      if (histColDriver.trim()) {
        const q = histColDriver.toLowerCase().trim();
        const combined = `${t.driverName || ''} ${t.transporterName || ''}`.toLowerCase();
        if (!combined.includes(q)) return false;
      }
      if (histColPoSupplier.trim()) {
        const q = histColPoSupplier.toLowerCase().trim();
        const combined = `${t.poNumber || ''} ${t.supplierName || ''}`.toLowerCase();
        if (!combined.includes(q)) return false;
      }
      if (histColDate.trim()) {
        const q = histColDate.toLowerCase().trim();
        const formatted = t.gateInTime
          ? new Date(t.gateInTime)
              .toLocaleDateString('id-ID', {
                day: '2-digit',
                month: '2-digit',
                year: 'numeric',
              })
              .toLowerCase()
          : '';
        const isoDate = (t.gateInTime || '').slice(0, 10).toLowerCase();
        if (!formatted.includes(q) && !isoDate.includes(q)) return false;
      }
      if (histColTimeline.trim()) {
        const q = histColTimeline.toLowerCase().trim();
        const { totalDuration } = getOperationalTimeline(t);
        if (!(totalDuration.text || '').toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [
    baseFilteredHistoryTrucks,
    historySupplierFilter,
    histColPlate,
    histColRit,
    histColStatus,
    histColDriver,
    histColPoSupplier,
    histColDate,
    histColTimeline,
    transactions,
    schedules,
  ]);

  // Reset pagination to page 1 when filters change
  useEffect(() => {
    setHistoryPage(1);
  }, [
    historyFilter,
    historySupplierFilter,
    histColPlate,
    histColRit,
    histColStatus,
    histColDriver,
    histColPoSupplier,
    histColDate,
    histColTimeline,
  ]);

  const totalHistoryPages = Math.max(1, Math.ceil(filteredHistoryTrucks.length / HISTORY_PAGE_SIZE));
  const safeHistoryPage = Math.min(historyPage, totalHistoryPages);
  const historyStartIdx = (safeHistoryPage - 1) * HISTORY_PAGE_SIZE;
  const paginatedHistoryTrucks = useMemo(
    () => filteredHistoryTrucks.slice(historyStartIdx, historyStartIdx + HISTORY_PAGE_SIZE),
    [filteredHistoryTrucks, historyStartIdx]
  );

  // Build compact page list for pagination controls
  const historyPageNumbers = useMemo(() => {
    const pages: (number | 'ellipsis')[] = [];
    if (totalHistoryPages <= 7) {
      for (let i = 1; i <= totalHistoryPages; i++) pages.push(i);
      return pages;
    }
    pages.push(1);
    if (safeHistoryPage > 3) pages.push('ellipsis');
    const start = Math.max(2, safeHistoryPage - 1);
    const end = Math.min(totalHistoryPages - 1, safeHistoryPage + 1);
    for (let i = start; i <= end; i++) pages.push(i);
    if (safeHistoryPage < totalHistoryPages - 2) pages.push('ellipsis');
    pages.push(totalHistoryPages);
    return pages;
  }, [totalHistoryPages, safeHistoryPage]);

  const formatMinutesBadge = (minutes: number | null | undefined) => {
    if (minutes === null || minutes === undefined || Number.isNaN(minutes) || minutes < 0) return '-';
    if (minutes === 0) return '0 mnt';
    const hrs = Math.floor(minutes / 60);
    const mins = minutes % 60;
    if (hrs > 0) return `${hrs}j ${mins}m`;
    return `${mins} mnt`;
  };

  const toggleExpand = (id: string) => {
    setExpandedTxId((prev) => (prev === id ? null : id));
  };

  return (
    <div className="space-y-6">
      {/* Top Dashboard Header & KPI Scope Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-300 rounded-xl px-5 py-3.5 shadow-xs">
        <div className="space-y-1">
          <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-wide flex items-center gap-2.5">
            <LayoutDashboard className="w-6 h-6 text-amber-600 shrink-0" />
            <span>DASHBOARD</span>
          </h2>
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-700 font-semibold">
            <Filter className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span>Periode Ringkasan :</span>
            <span className="text-[11px] font-normal text-slate-500">
              Data alur dan all proses transaksi Batubara
            </span>
          </div>
        </div>
      </div>

      {/* Top Welcome & KPI Metric Strip */}
      <div className="relative z-20 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-4">
        {/* KPI 1: Total Ritase Armada Diterima (sama persis sistemnya dengan Rekap Historis) */}
        <div
          className={`relative ${isRitasePopupOpen ? 'z-30' : 'z-10'} bg-gradient-to-b from-white via-white to-slate-50/90 border border-slate-300/90 border-b-[4px] border-b-slate-300 rounded-xl p-4 shadow-[0_10px_22px_-6px_rgba(15,23,42,0.16),0_4px_8px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.95)] hover:-translate-y-0.5 hover:border-sky-400 hover:border-b-sky-500 hover:shadow-[0_14px_26px_-6px_rgba(15,23,42,0.2),0_6px_10px_-3px_rgba(15,23,42,0.1),inset_0_1px_0_rgba(255,255,255,1)] transition-all duration-200 cursor-pointer focus:outline-none`}
          tabIndex={0}
          onMouseEnter={() => setIsRitasePopupOpen(true)}
          onMouseLeave={() => setIsRitasePopupOpen(false)}
          onFocus={() => setIsRitasePopupOpen(true)}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setIsRitasePopupOpen(false);
            }
          }}
          onClick={() => setIsRitasePopupOpen((prev) => !prev)}
        >
          <div className="flex items-center justify-between text-slate-600 text-xs font-medium mb-1">
            <span>Total Ritase Armada Diterima</span>
            <Truck className="w-4 h-4 text-sky-600 shrink-0" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl 2xl:text-3xl font-bold text-slate-950 font-mono-num">
              {ritaseOverview.totalTrucks.toLocaleString('id-ID')}
            </span>
            <span className="text-xs font-bold text-slate-600">Ritase</span>
          </div>
          <div className="mt-2 text-[11px] text-slate-600 flex items-center justify-between border-t border-slate-100 pt-1.5">
            <span>
              {ritaseOverview.completedTrucks} Selesai · {ritaseOverview.inProgressTrucks} Proses
            </span>
            <span className="font-mono-num font-bold text-sky-800 whitespace-nowrap">
              {ritaseOverview.avgTonsPerTruck.toFixed(2)} T/Rit
            </span>
          </div>

          {/* Hover Pop-up Notification: Breakdown Ritase & On Progress per Vendor */}
          {isRitasePopupOpen && (
            <div
              className="absolute top-full left-0 pt-2 w-full sm:w-[440px] z-50"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="bg-white border border-slate-300 rounded-xl shadow-2xl ring-1 ring-slate-900/10 overflow-hidden cursor-default">
                {/* Pop-up Header */}
                <div className="px-3.5 py-2.5 bg-sky-50 border-b border-slate-200 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-6 h-6 rounded-lg bg-sky-100 border border-sky-200 flex items-center justify-center shrink-0">
                      <Building2 className="w-3.5 h-3.5 text-sky-700" />
                    </div>
                    <div className="min-w-0">
                      <h5 className="text-xs font-extrabold text-slate-900 leading-tight truncate">
                        Rincian Ritase & On Progress per Vendor
                      </h5>
                      <p className="text-[10px] text-slate-600 leading-tight mt-0.5">
                        Breakdown armada diterima dan sisa ritase on progress
                      </p>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-md bg-white border border-sky-200 text-[10px] font-mono-num font-bold text-sky-800 shrink-0">
                    {vendorRitaseBreakdown.length} Vendor
                  </span>
                </div>

                {/* Vendor List */}
                <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                  {vendorRitaseBreakdown.length === 0 ? (
                    <div className="px-4 py-5 text-center text-xs text-slate-500">
                      Belum ada data ritase vendor.
                    </div>
                  ) : (
                    vendorRitaseBreakdown.map((vendor) => {
                      const scheduleTotal = vendor.totalScheduledRits;
                      const completedPct =
                        scheduleTotal > 0
                          ? Math.min(100, (vendor.completedRits / scheduleTotal) * 100)
                          : 100;
                      const inProcessPct =
                        scheduleTotal > 0
                          ? Math.min(100 - completedPct, (vendor.inProcessRits / scheduleTotal) * 100)
                          : 0;

                      return (
                        <div
                          key={vendor.vendorName}
                          className="px-3.5 py-2.5 hover:bg-slate-50/80 transition-colors space-y-1.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-slate-900 leading-snug break-words">
                                {vendor.vendorName}
                              </div>
                              {vendor.poNumbers.length > 0 && (
                                <div className="text-[10px] font-mono-num text-slate-500 mt-0.5">
                                  PO: {vendor.poNumbers.join(', ')}
                                </div>
                              )}
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10.5px] font-mono-num font-bold border shrink-0 whitespace-nowrap ${
                                vendor.onProgressTotalRits > 0
                                  ? 'bg-amber-50 text-amber-800 border-amber-300'
                                  : 'bg-emerald-50 text-emerald-800 border-emerald-300'
                              }`}
                            >
                              {vendor.onProgressTotalRits > 0
                                ? `On Progress: ${vendor.onProgressTotalRits} Rit`
                                : 'On Progress: 0 Rit'}
                            </span>
                          </div>

                          {/* Numeric Detail Row */}
                          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10.5px]">
                            <div className="flex flex-wrap items-center gap-2 font-mono-num">
                              <span className="text-slate-700 font-semibold">
                                Diterima:{' '}
                                <strong className="text-slate-950">
                                  {scheduleTotal > 0
                                    ? `${vendor.totalReceivedRits}/${scheduleTotal}`
                                    : vendor.totalReceivedRits}{' '}
                                  Rit
                                </strong>
                              </span>
                              <span className="text-emerald-700 font-semibold">
                                Selesai: {vendor.completedRits}
                              </span>
                              <span
                                className={`font-semibold ${
                                  vendor.inProcessRits > 0 ? 'text-sky-700' : 'text-slate-500'
                                }`}
                              >
                                Proses: {vendor.inProcessRits}
                              </span>
                              {vendor.awaitingArrivalRits > 0 && (
                                <span className="text-amber-800 font-semibold">
                                  Sisa Jadwal: {vendor.awaitingArrivalRits}
                                </span>
                              )}
                            </div>
                            <span className="font-mono-num text-[10px] text-slate-600 font-semibold">
                              {vendor.nettoTons.toLocaleString('id-ID', {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}{' '}
                              Ton
                            </span>
                          </div>

                          {/* Schedule Progress Bar */}
                          {scheduleTotal > 0 && (
                            <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden flex">
                              <div
                                className="h-full bg-emerald-500 transition-all duration-300"
                                style={{ width: `${completedPct}%` }}
                              />
                              {inProcessPct > 0 && (
                                <div
                                  className="h-full bg-sky-500 transition-all duration-300"
                                  style={{ width: `${inProcessPct}%` }}
                                />
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Pop-up Footer Summary */}
                <div className="px-3.5 py-2 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                  <span className="text-slate-600 font-medium font-mono-num">
                    Total Diterima:{' '}
                    <strong className="text-slate-900">{ritaseOverview.totalTrucks} Rit</strong>
                  </span>
                  <span
                    className={`font-mono-num font-bold ${
                      totalVendorOnProgressRits > 0 ? 'text-amber-800' : 'text-emerald-700'
                    }`}
                  >
                    Total On Progress: {totalVendorOnProgressRits} Rit
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* KPI 2: Qty Realisasi Penerimaan (Kg) with Vendor Netto Breakdown Hover Pop-up */}
        <div
          className={`relative ${isNettoPopupOpen ? 'z-30' : 'z-10'} bg-gradient-to-b from-white via-white to-slate-50/90 border border-slate-300/90 border-b-[4px] border-b-slate-300 rounded-xl p-4 shadow-[0_10px_22px_-6px_rgba(15,23,42,0.16),0_4px_8px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.95)] hover:-translate-y-0.5 hover:border-amber-400 hover:border-b-amber-500 hover:shadow-[0_14px_26px_-6px_rgba(15,23,42,0.2),0_6px_10px_-3px_rgba(15,23,42,0.1),inset_0_1px_0_rgba(255,255,255,1)] transition-all duration-200 cursor-pointer focus:outline-none`}
          tabIndex={0}
          onMouseEnter={() => setIsNettoPopupOpen(true)}
          onMouseLeave={() => setIsNettoPopupOpen(false)}
          onFocus={() => setIsNettoPopupOpen(true)}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setIsNettoPopupOpen(false);
            }
          }}
          onClick={() => setIsNettoPopupOpen((prev) => !prev)}
        >
          <div className="flex items-center justify-between text-slate-600 text-xs font-medium mb-1">
            <span>Qty Realisasi Penerimaan (Kg)</span>
            <TrendingUp className="w-4 h-4 text-amber-600 shrink-0" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl 2xl:text-3xl font-bold text-slate-900 font-mono-num">
              {totalKgRealized.toLocaleString('id-ID')}
            </span>
            <span className="text-xs font-semibold text-slate-600">Kg</span>
          </div>
          <div className="mt-2 text-[11px] text-slate-600">
            {completedToday.length > 0 ? (
              <span>
                Setara{' '}
                <strong className="text-slate-900 font-mono-num font-bold">
                  {(totalKgRealized / 1000).toLocaleString('id-ID', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}{' '}
                  Ton
                </strong>{' '}
                ({completedToday.length} armada)
              </span>
            ) : (
              <span>Belum ada armada selesai ditimbang</span>
            )}
          </div>

          {/* Hover Pop-up: Breakdown Total Berat Netto per Vendor */}
          {isNettoPopupOpen && (
            <div
              className="absolute top-full left-0 sm:left-auto sm:right-0 lg:right-auto lg:left-0 pt-2 w-full sm:w-[440px] z-50"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="bg-white border border-slate-300 rounded-xl shadow-2xl ring-1 ring-slate-900/10 overflow-hidden cursor-default">
                {/* Pop-up Header */}
                <div className="px-3.5 py-2.5 bg-amber-50 border-b border-slate-200 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-6 h-6 rounded-lg bg-amber-100 border border-amber-200 flex items-center justify-center shrink-0">
                      <Scale className="w-3.5 h-3.5 text-amber-700" />
                    </div>
                    <div className="min-w-0">
                      <h5 className="text-xs font-extrabold text-slate-900 leading-tight truncate">
                        Rincian Berat Netto per Vendor
                      </h5>
                      <p className="text-[10px] text-slate-600 leading-tight mt-0.5">
                        Breakdown penerimaan netto aktual dari armada masuk
                      </p>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-md bg-white border border-amber-200 text-[10px] font-mono-num font-bold text-amber-800 shrink-0">
                    {vendorNettoBreakdown.length} Vendor
                  </span>
                </div>

                {/* Vendor List */}
                <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                  {vendorNettoBreakdown.length === 0 ? (
                    <div className="px-4 py-5 text-center text-xs text-slate-500">
                      Belum ada data penerimaan netto vendor.
                    </div>
                  ) : (
                    vendorNettoBreakdown.map((vendor) => (
                      <div
                        key={vendor.vendorName}
                        className="px-3.5 py-2.5 hover:bg-slate-50/80 transition-colors space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900 leading-snug break-words">
                              {vendor.vendorName}
                            </div>
                            {vendor.poNumbers.length > 0 && (
                              <div className="text-[10px] font-mono-num text-slate-500 mt-0.5">
                                PO: {vendor.poNumbers.join(', ')}
                              </div>
                            )}
                          </div>
                          <span className="px-2 py-0.5 rounded-md text-[10.5px] font-mono-num font-bold border bg-amber-50 text-amber-900 border-amber-300 shrink-0 whitespace-nowrap">
                            {vendor.totalKg.toLocaleString('id-ID')} Kg
                          </span>
                        </div>

                        {/* Numeric Detail Row */}
                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10.5px] font-mono-num">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-slate-700 font-semibold">
                              {vendor.totalTons.toLocaleString('id-ID', {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}{' '}
                              Ton
                            </span>
                            <span className="text-slate-500">·</span>
                            <span className="text-sky-700 font-semibold">
                              {vendor.truckCount} Rit
                            </span>
                            <span className="text-slate-500">·</span>
                            <span className="text-slate-600">
                              Avg {vendor.avgKgPerTruck.toLocaleString('id-ID')} Kg/Rit
                            </span>
                          </div>
                          <span className="text-amber-800 font-bold">
                            {vendor.sharePct.toFixed(1)}%
                          </span>
                        </div>

                        {/* Contribution Bar */}
                        <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full bg-amber-500 transition-all duration-300"
                            style={{ width: `${Math.min(100, vendor.sharePct)}%` }}
                          />
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Pop-up Footer Summary */}
                <div className="px-3.5 py-2 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono-num">
                  <span className="text-slate-600 font-medium">
                    Total Netto:{' '}
                    <strong className="text-slate-900">
                      {totalKgRealized.toLocaleString('id-ID')} Kg
                    </strong>
                  </span>
                  <span className="font-bold text-amber-900">
                    {(totalKgRealized / 1000).toLocaleString('id-ID', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}{' '}
                    Ton ({completedToday.length} Rit)
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>

        <div
          role="button"
          tabIndex={0}
          onClick={() => onNavigate('coal-outgoing')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onNavigate('coal-outgoing');
            }
          }}
          title="Klik untuk melihat rincian Operasional Pengeluaran Batubara"
          className="bg-gradient-to-b from-white via-white to-slate-50/90 border border-slate-300/90 border-b-[4px] border-b-slate-300 rounded-xl p-4 shadow-[0_10px_22px_-6px_rgba(15,23,42,0.16),0_4px_8px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.95)] hover:-translate-y-0.5 hover:border-amber-400 hover:border-b-amber-500 hover:shadow-[0_14px_26px_-6px_rgba(15,23,42,0.2),0_6px_10px_-3px_rgba(15,23,42,0.1),inset_0_1px_0_rgba(255,255,255,1)] active:translate-y-0 transition-all duration-200 cursor-pointer"
        >
          <div className="flex items-center justify-between text-slate-600 text-xs font-medium mb-1">
            <span>{kpiScope === 'TODAY' ? 'Pengeluaran Hari Ini' : 'Total Pengeluaran'}</span>
            <TrendingDown className="w-4 h-4 text-rose-700 shrink-0" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl 2xl:text-3xl font-bold text-rose-700 font-mono-num">
              {outgoingStats.scopedTons.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <span className="text-xs font-semibold text-slate-600">Ton</span>
          </div>
          <div className="mt-2 text-[11px] text-slate-600 space-y-0.5">
            <div className="font-mono-num">
              {outgoingStats.scopedKg.toLocaleString('id-ID')} Kg · <strong className="text-slate-900 font-bold">{outgoingStats.scopedCount}</strong> catatan
            </div>
            <div>
              {kpiScope === 'TODAY'
                ? `Kumulatif: ${outgoingStats.totalAllOutgoingTons.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Ton`
                : 'Sinkron Operasional Pengeluaran'}
            </div>
          </div>
        </div>

        {(() => {
          const isSaldoAtOrBelowMin =
            stockEndurance.currentStockTons <= 0 ||
            (stockEndurance.safetyStockTons > 0 &&
              stockEndurance.currentStockTons <= stockEndurance.safetyStockTons);

          return (
            <div
              role="button"
              tabIndex={0}
              onClick={() => onNavigate('coal-outgoing')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onNavigate('coal-outgoing');
                }
              }}
              title="Klik untuk melihat rincian penerimaan & pengeluaran stok batubara"
              className={`rounded-xl p-4 transition-all duration-200 cursor-pointer hover:-translate-y-0.5 active:translate-y-0 ${
                isSaldoAtOrBelowMin
                  ? 'bg-gradient-to-b from-red-100 via-red-200/95 to-red-300/80 border-2 border-red-500 border-b-[4px] border-b-red-600 shadow-[0_10px_22px_-6px_rgba(220,38,38,0.32),0_4px_8px_-2px_rgba(220,38,38,0.18),inset_0_1px_0_rgba(255,255,255,0.75)] hover:border-red-600 hover:shadow-[0_14px_26px_-6px_rgba(220,38,38,0.38),0_6px_10px_-3px_rgba(220,38,38,0.22)]'
                  : 'bg-gradient-to-b from-lime-100 via-lime-200/90 to-lime-300/80 border-2 border-lime-500 border-b-[4px] border-b-lime-600 shadow-[0_10px_22px_-6px_rgba(101,163,13,0.32),0_4px_8px_-2px_rgba(101,163,13,0.18),inset_0_1px_0_rgba(255,255,255,0.8)] hover:border-lime-600 hover:shadow-[0_14px_26px_-6px_rgba(101,163,13,0.38),0_6px_10px_-3px_rgba(101,163,13,0.22)]'
              }`}
            >
              <div
                className={`flex items-center justify-between text-xs font-bold mb-1 ${
                  isSaldoAtOrBelowMin ? 'text-red-900' : 'text-lime-900'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  {isSaldoAtOrBelowMin ? (
                    <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-500 opacity-85" />
                      <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-red-600" />
                    </span>
                  ) : (
                    <span
                      className="inline-flex h-2 w-2 rounded-full bg-lime-600 shrink-0"
                      aria-hidden="true"
                    />
                  )}
                  <span>Saldo Akhir</span>
                </span>
                <Warehouse
                  className={`w-4 h-4 ${isSaldoAtOrBelowMin ? 'text-red-700' : 'text-lime-800'}`}
                />
              </div>
              <div className="flex items-baseline gap-2">
                <span
                  className={`text-2xl 2xl:text-3xl font-black font-mono-num ${
                    isSaldoAtOrBelowMin ? 'text-red-950' : 'text-lime-950'
                  }`}
                >
                  {outgoingStats.estimatedStockBalanceTons.toLocaleString('id-ID', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </span>
                <span
                  className={`text-xs font-bold ${
                    isSaldoAtOrBelowMin ? 'text-red-900' : 'text-lime-900'
                  }`}
                >
                  Ton
                </span>
              </div>
              <div className="mt-2 text-[11px] space-y-0.5">
                <div className="flex items-center justify-between gap-2 font-mono-num">
                  <span
                    className={`font-bold ${
                      isSaldoAtOrBelowMin ? 'text-red-950' : 'text-lime-950'
                    }`}
                  >
                    {outgoingStats.estimatedStockBalanceKg.toLocaleString('id-ID')} Kg
                  </span>
                  {stockEndurance.daysOfSupply !== null && (
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold border whitespace-nowrap shrink-0 ${
                        isSaldoAtOrBelowMin || stockEndurance.statusLevel === 'CRITICAL'
                          ? 'bg-white/90 text-red-900 border-red-400'
                          : stockEndurance.statusLevel === 'WARNING'
                            ? 'bg-amber-50 text-amber-900 border-amber-400'
                            : 'bg-white/90 text-lime-900 border-lime-400'
                      }`}
                    >
                      ±{stockEndurance.daysOfSupply.toLocaleString('id-ID')} Hr
                    </span>
                  )}
                </div>
                <div
                  className={`font-mono-num text-[10.5px] font-semibold ${
                    isSaldoAtOrBelowMin ? 'text-red-900' : 'text-lime-900'
                  }`}
                >
                  Masuk{' '}
                  {outgoingStats.totalAllIncomingTons.toLocaleString('id-ID', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}{' '}
                  T − Keluar{' '}
                  {outgoingStats.totalAllOutgoingTons.toLocaleString('id-ID', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}{' '}
                  T
                </div>
              </div>
            </div>
          );
        })()}

        <div className="bg-gradient-to-b from-white via-white to-slate-50/90 border border-slate-300/90 border-b-[4px] border-b-slate-300 rounded-xl p-4 shadow-[0_10px_22px_-6px_rgba(15,23,42,0.16),0_4px_8px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.95)] hover:-translate-y-0.5 hover:shadow-[0_14px_26px_-6px_rgba(15,23,42,0.2),0_6px_10px_-3px_rgba(15,23,42,0.1),inset_0_1px_0_rgba(255,255,255,1)] transition-all duration-200">
          <div className="flex items-center justify-between text-slate-600 text-xs font-medium mb-1">
            <span>Armada Truck</span>
            <Truck className="w-4 h-4 text-blue-700 shrink-0" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl 2xl:text-3xl font-bold text-blue-700 font-mono-num">
              {activeTrucksInside.length + scheduleOnProgressCount}
            </span>
            <span className="text-xs font-semibold text-slate-700">Truck Sedang Proses</span>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-100 flex flex-wrap items-center gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => onNavigate('schedules', 'ON_WAY')}
              title="Buka Jadwal Pengiriman — filter status On Progress"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-b-2 border-sky-300 border-b-sky-400 bg-sky-50 hover:bg-sky-100 text-sky-900 font-semibold transition-colors cursor-pointer"
            >
              <span className="font-mono-num font-bold">{scheduleOnProgressCount}</span>
              <span>On Progress</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('schedules', 'SCHEDULED')}
              title="Buka Jadwal Pengiriman — filter status Wait Progress"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-b-2 border-amber-300 border-b-amber-400 bg-amber-50 hover:bg-amber-100 text-amber-900 font-semibold transition-colors cursor-pointer"
            >
              <span className="font-mono-num font-bold">{scheduleWaitProgressCount}</span>
              <span>Wait Progress</span>
            </button>
          </div>
        </div>

        <div
          role="button"
          tabIndex={0}
          onClick={() => setIsActivePoDetailOpen((prev) => !prev)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setIsActivePoDetailOpen((prev) => !prev);
            }
          }}
          title="Klik untuk melihat detail PO yang masih aktif atau memiliki kiriman on progress"
          className={`bg-gradient-to-b from-white via-white to-slate-50/90 border border-b-[4px] rounded-xl p-4 transition-all duration-200 cursor-pointer select-none hover:-translate-y-0.5 active:translate-y-0 ${
            isActivePoDetailOpen
              ? 'border-amber-500 border-b-amber-600 ring-2 ring-amber-200/80 shadow-[0_12px_24px_-6px_rgba(217,119,6,0.24),0_4px_8px_-2px_rgba(217,119,6,0.12),inset_0_1px_0_rgba(255,255,255,0.95)]'
              : 'border-slate-300/90 border-b-slate-300 shadow-[0_10px_22px_-6px_rgba(15,23,42,0.16),0_4px_8px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.95)] hover:border-amber-400 hover:border-b-amber-500 hover:shadow-[0_14px_26px_-6px_rgba(15,23,42,0.2),0_6px_10px_-3px_rgba(15,23,42,0.1),inset_0_1px_0_rgba(255,255,255,1)]'
          }`}
        >
          <div className="flex items-center justify-between gap-1 mb-1">
            <span className="text-[11px] text-slate-600 font-medium">Total PO</span>
            <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded shadow-2xs">
              <span>{isActivePoDetailOpen ? 'Tutup Detail' : 'Detail PO'}</span>
              {isActivePoDetailOpen ? (
                <ChevronUp className="w-3 h-3" />
              ) : (
                <ChevronDown className="w-3 h-3" />
              )}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-2xl 2xl:text-3xl font-bold text-slate-900 font-mono-num">
              {purchaseOrders.length}
            </span>
            <span className="text-[11px] text-amber-700 font-semibold text-right">
              {activePoOverview.activeCount} Aktif · {activePoOverview.onProgressCount} On Progress
            </span>
          </div>
          {activePoOverview.summaries.length > 0 && (
            <div className="mt-2 pt-2 border-t border-slate-100 flex flex-wrap items-center gap-1">
              {activePoOverview.summaries.slice(0, 3).map((item) => (
                <span
                  key={item.po.id}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-amber-50 text-amber-900 border border-amber-200"
                >
                  <span>{item.po.poNumber}</span>
                  {item.hasOnProgressDelivery && (
                    <span className="w-1.5 h-1.5 rounded-full bg-sky-500" title="Ada kiriman on progress" />
                  )}
                </span>
              ))}
              {activePoOverview.summaries.length > 3 && (
                <span className="text-[10px] font-semibold text-slate-500">
                  +{activePoOverview.summaries.length - 3} lainnya
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Expandable Detail Panel (Hanya muncul saat kartu Total PO diklik) */}
      {isActivePoDetailOpen && (
        <div className="bg-white border-2 border-amber-300 rounded-xl p-4 shadow-xs space-y-3.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-2.5 border-b border-slate-200">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <FileText className="w-4 h-4 text-amber-600" />
                <span>Detail PO Aktif &amp; Pengiriman On Progress</span>
              </h3>
              <p className="text-[11px] text-slate-600 mt-0.5">
                Menampilkan daftar PO berstatus aktif atau yang masih memiliki jadwal pengiriman / armada dalam proses bongkar.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setActivePoFilterMode('ALL')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                  activePoFilterMode === 'ALL'
                    ? 'bg-amber-500 text-slate-950 border-amber-500'
                    : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                }`}
              >
                Semua ({activePoOverview.summaries.length})
              </button>
              <button
                type="button"
                onClick={() => setActivePoFilterMode('ACTIVE')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                  activePoFilterMode === 'ACTIVE'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                }`}
              >
                Status Aktif ({activePoOverview.activeCount})
              </button>
              <button
                type="button"
                onClick={() => setActivePoFilterMode('ON_PROGRESS')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                  activePoFilterMode === 'ON_PROGRESS'
                    ? 'bg-sky-600 text-white border-sky-600'
                    : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                }`}
              >
                Kiriman On Progress ({activePoOverview.onProgressCount})
              </button>
              <button
                type="button"
                onClick={() => onNavigate('po')}
                className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-500 hover:bg-amber-600 text-slate-950 text-[11px] font-bold rounded-lg transition-colors shadow-2xs cursor-pointer"
              >
                <span>Kelola PO</span>
                <ArrowRight className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => setIsActivePoDetailOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                title="Tutup panel detail PO"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {filteredDashboardActivePos.length === 0 ? (
            <div className="py-6 px-4 text-center text-xs text-slate-500 bg-slate-50 rounded-lg border border-dashed border-slate-300">
              Belum ada PO aktif atau kiriman yang sedang berjalan saat ini.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {filteredDashboardActivePos.map((item) => {
                const isAllRitsDone =
                  item.totalScheduledRits > 0 && item.completedRits >= item.totalScheduledRits;

                return (
                  <div
                    key={item.po.id}
                    className="p-3.5 rounded-xl bg-slate-50/70 border border-slate-300 hover:border-amber-400 transition-colors space-y-2.5 flex flex-col justify-between"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono text-sm font-black text-amber-900">
                              {item.po.poNumber}
                            </span>
                            <span className="text-[10px] font-mono text-slate-500">
                              ({item.po.contractDate})
                            </span>
                          </div>
                          <div
                            className="text-xs font-bold text-slate-900 mt-0.5 truncate"
                            title={item.po.supplierName}
                          >
                            {item.po.supplierName}
                          </div>
                        </div>

                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                              item.isOnProgressPo
                                ? 'bg-sky-50 text-sky-800 border-sky-300'
                                : item.isWaitProgressPo
                                  ? 'bg-amber-50 text-amber-800 border-amber-300'
                                  : item.isActivePo
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                    : 'bg-slate-100 text-slate-600 border-slate-300'
                            }`}
                          >
                            {item.displayStatus}
                          </span>
                          {item.hasOnProgressDelivery && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-sky-50 text-sky-800 border border-sky-300">
                              <Clock className="w-2.5 h-2.5" />
                              <span>On Progress</span>
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] font-mono-num">
                          <span className="text-slate-600">
                            Realisasi:{' '}
                            <strong className="text-emerald-800">
                              {item.actualNettoKg.toLocaleString('id-ID')}
                            </strong>{' '}
                            / {item.po.targetTonnage.toLocaleString('id-ID')} Kg
                          </span>
                          <span className="font-bold text-slate-900">
                            {item.progressPct.toFixed(1)}%
                          </span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-amber-500 rounded-full transition-all"
                            style={{ width: `${Math.min(100, item.progressPct)}%` }}
                          />
                        </div>
                        <div className="text-[10px] text-slate-600 font-mono-num flex items-center justify-between">
                          <span>
                            Sisa Kuota:{' '}
                            <strong className="text-amber-800">
                              {item.remainingKg.toLocaleString('id-ID')} Kg
                            </strong>
                          </span>
                          <span>Tol. ±{item.po.tolerancePercentage}%</span>
                        </div>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-mono-num font-bold border ${
                            isAllRitsDone
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                              : 'bg-white text-slate-800 border-slate-300'
                          }`}
                        >
                          <Calendar
                            className={`w-3 h-3 ${isAllRitsDone ? 'text-emerald-600' : 'text-amber-600'}`}
                          />
                          <span>
                            {item.completedRits}/{item.totalScheduledRits} Rit
                          </span>
                        </span>
                        {item.inProgressTxCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-semibold">
                            {item.inProgressTxCount} truk proses
                          </span>
                        )}
                        {item.pendingScheduleCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-900 border border-sky-300 text-[10px] font-semibold">
                            {item.pendingScheduleCount} rit dlm perjalanan
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onNavigate('schedules')}
                          className="text-[11px] font-bold text-sky-700 hover:text-sky-900 underline cursor-pointer"
                        >
                          Jadwal
                        </button>
                        <button
                          type="button"
                          onClick={() => onNavigate('po')}
                          className="text-[11px] font-bold text-amber-800 hover:text-amber-950 underline cursor-pointer"
                        >
                          Menu PO →
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* KETAHANAN STOK (DAYS OF SUPPLY) & BATAS STOK MINIMUM (SAFETY STOCK)       */}
      {/* ========================================================================= */}
      <div
        className={`bg-white rounded-xl p-4 sm:p-5 shadow-sm border transition-colors space-y-3.5 ${
          stockEndurance.statusLevel === 'CRITICAL'
            ? 'border-rose-400 ring-1 ring-rose-200'
            : stockEndurance.statusLevel === 'WARNING'
              ? 'border-amber-400 ring-1 ring-amber-200'
              : 'border-slate-300'
        }`}
      >
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-slate-200">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <div
              className={`w-8 h-8 rounded-lg flex items-center justify-center border shrink-0 ${
                stockEndurance.statusLevel === 'CRITICAL'
                  ? 'bg-rose-50 border-rose-300 text-rose-700'
                  : stockEndurance.statusLevel === 'WARNING'
                    ? 'bg-amber-50 border-amber-300 text-amber-700'
                    : 'bg-emerald-50 border-emerald-300 text-emerald-700'
              }`}
            >
              {stockEndurance.statusLevel === 'CRITICAL' || stockEndurance.statusLevel === 'WARNING' ? (
                <ShieldAlert className="w-4 h-4" />
              ) : (
                <ShieldCheck className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-slate-900 tracking-wide">
                  Ketahanan Stok Batubara (Days of Supply)
                </h3>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border ${
                    stockEndurance.statusLevel === 'CRITICAL'
                      ? 'bg-rose-50 text-rose-800 border-rose-300'
                      : stockEndurance.statusLevel === 'WARNING'
                        ? 'bg-amber-50 text-amber-800 border-amber-300'
                        : stockEndurance.statusLevel === 'NO_USAGE'
                          ? 'bg-sky-50 text-sky-800 border-sky-300'
                          : 'bg-emerald-50 text-emerald-800 border-emerald-300'
                  }`}
                >
                  {stockEndurance.statusLabel}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 mt-0.5">
                Estimasi hari bertahan berdasarkan Saldo Akhir ÷ rata-rata pemakaian harian & batas stok minimum
              </p>
            </div>
          </div>

          {/* Right Controls: Window Selector + Threshold Settings */}
          <div className="flex flex-wrap items-center gap-2">
            {stockEndurance.usageSource !== 'MANUAL' && (
              <div className="inline-flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-lg border border-slate-300 text-[11px]">
                {(
                  [
                    { key: 'ALL', label: 'Semua' },
                    { key: '7D', label: '7 Hr' },
                    { key: '30D', label: '30 Hr' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => handleChangeUsageWindow(opt.key)}
                    className={`px-2 py-1 rounded-md font-bold transition-colors cursor-pointer ${
                      stockSafetyConfig.usageWindow === opt.key
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={handleOpenSafetyConfig}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                isSafetyConfigOpen
                  ? 'bg-amber-50 text-amber-900 border-amber-400'
                  : 'bg-white text-slate-700 border-slate-300 hover:border-amber-400 hover:text-slate-900'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-amber-600" />
              <span>Atur Batas Aman</span>
            </button>
          </div>
        </div>

        {/* Inline Settings Form (Collapsible) */}
        {isSafetyConfigOpen && (
          <form
            onSubmit={handleSaveSafetyConfig}
            className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Batas Stok Minimum (Ton)
                </label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={draftSafetyStock}
                  onChange={(e) => setDraftSafetyStock(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-mono-num text-xs text-slate-900 focus:outline-none focus:border-amber-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Ambang Waspada / Reorder (Hari)
                </label>
                <input
                  type="number"
                  min={1}
                  step="1"
                  value={draftWarningDays}
                  onChange={(e) => setDraftWarningDays(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-mono-num text-xs text-slate-900 focus:outline-none focus:border-amber-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Ambang Kritis (Hari)
                </label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={draftCriticalDays}
                  onChange={(e) => setDraftCriticalDays(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-mono-num text-xs text-slate-900 focus:outline-none focus:border-amber-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Estimasi Pemakaian (Ton/Hari)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={draftManualUsage}
                  onChange={(e) => setDraftManualUsage(e.target.value)}
                  placeholder="0 = Otomatis dari pengeluaran"
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-mono-num text-xs text-slate-900 focus:outline-none focus:border-amber-500"
                />
                <span className="text-[10px] text-slate-500 block mt-0.5">
                  Isi 0 untuk otomatis (data harian aktual, atau standar 31 Ton/Hr jika belum ada)
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={handleResetSafetyConfig}
                className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 transition-colors cursor-pointer"
              >
                Reset Default
              </button>
              <button
                type="button"
                onClick={() => setIsSafetyConfigOpen(false)}
                className="px-3 py-1 rounded-lg text-[11px] font-semibold bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-3.5 py-1 rounded-lg text-[11px] font-bold bg-amber-500 hover:bg-amber-600 text-slate-950 transition-colors cursor-pointer"
              >
                Simpan Pengaturan
              </button>
            </div>
          </form>
        )}

        {/* 4 Key Endurance Metrics */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {/* Metric 1: Days of Supply */}
          <div className="bg-gradient-to-b from-white via-white to-slate-50/90 border border-slate-300/90 border-b-[4px] border-b-slate-300 rounded-xl p-3.5 shadow-[0_10px_22px_-6px_rgba(15,23,42,0.16),0_4px_8px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.95)] hover:-translate-y-0.5 hover:shadow-[0_14px_26px_-6px_rgba(15,23,42,0.2),0_6px_10px_-3px_rgba(15,23,42,0.1),inset_0_1px_0_rgba(255,255,255,1)] transition-all duration-200">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 mb-1">
              <span>Estimasi Bertahan</span>
              <Clock className="w-3.5 h-3.5 text-amber-600" />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span
                className={`text-2xl font-black font-mono-num ${
                  stockEndurance.statusLevel === 'CRITICAL'
                    ? 'text-rose-700'
                    : stockEndurance.statusLevel === 'WARNING'
                      ? 'text-amber-700'
                      : stockEndurance.daysOfSupply !== null
                        ? 'text-emerald-700'
                        : 'text-slate-500'
                }`}
              >
                {stockEndurance.daysOfSupply !== null
                  ? stockEndurance.daysOfSupply.toLocaleString('id-ID', {
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 1,
                    })
                  : '—'}
              </span>
              <span className="text-xs font-bold text-slate-600">Hari</span>
            </div>
            <div className="mt-1.5 text-[10.5px] text-slate-600">
              {stockEndurance.estimatedDepletionDateLabel ? (
                <span>
                  Estimasi habis:{' '}
                  <strong className="font-mono-num text-slate-900">
                    {stockEndurance.estimatedDepletionDateLabel}
                  </strong>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigate('coal-outgoing')}
                  className="text-sky-700 hover:text-sky-900 font-semibold underline cursor-pointer"
                >
                  Catat pengeluaran / isi estimasi →
                </button>
              )}
            </div>
          </div>

          {/* Metric 2: Average Daily Usage */}
          <div className="bg-gradient-to-b from-white via-white to-slate-50/90 border border-slate-300/90 border-b-[4px] border-b-slate-300 rounded-xl p-3.5 shadow-[0_10px_22px_-6px_rgba(15,23,42,0.16),0_4px_8px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.95)] hover:-translate-y-0.5 hover:shadow-[0_14px_26px_-6px_rgba(15,23,42,0.2),0_6px_10px_-3px_rgba(15,23,42,0.1),inset_0_1px_0_rgba(255,255,255,1)] transition-all duration-200">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 mb-1">
              <span>Rata-Rata Pemakaian</span>
              <Activity className="w-3.5 h-3.5 text-sky-600" />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-black font-mono-num text-slate-900">
                {stockEndurance.avgDailyUsageTons > 0
                  ? stockEndurance.avgDailyUsageTons.toLocaleString('id-ID', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })
                  : '0,00'}
              </span>
              <span className="text-xs font-bold text-slate-600">Ton/Hr</span>
            </div>
            <div className="mt-1.5 text-[10.5px] text-slate-600">
              {stockEndurance.usageSource === 'MANUAL' ? (
                <span className="text-amber-800 font-semibold">
                  Menggunakan estimasi manual
                </span>
              ) : stockEndurance.usageSource === 'ACTUAL' ? (
                <span>
                  Dari <strong className="font-mono-num text-slate-900">{stockEndurance.activeUsageDaysCount}</strong> hari aktif
                  {stockEndurance.windowFallbackUsed ? ' (semua data)' : ''}
                </span>
              ) : stockEndurance.usageSource === 'STANDARD' ? (
                <span className="text-sky-800 font-semibold">
                  Acuan standar ±31.000 Kg/hr
                  {stockEndurance.excludedReconciliationCount > 0
                    ? ' (penyesuaian saldo dikecualikan)'
                    : ''}
                </span>
              ) : (
                <span>Belum ada catatan pengeluaran</span>
              )}
            </div>
          </div>

          {/* Metric 3: Saldo vs Safety Stock Gauge */}
          {(() => {
            const isAtOrBelowMinStock =
              stockEndurance.currentStockTons <= 0 ||
              (stockEndurance.safetyStockTons > 0 &&
                stockEndurance.currentStockTons <= stockEndurance.safetyStockTons);

            return (
              <div
                className={`rounded-xl p-3.5 transition-all duration-200 hover:-translate-y-0.5 ${
                  isAtOrBelowMinStock
                    ? 'bg-gradient-to-b from-red-100 via-red-200/95 to-red-300/80 border-2 border-red-500 border-b-[4px] border-b-red-600 shadow-[0_10px_22px_-6px_rgba(220,38,38,0.32),0_4px_8px_-2px_rgba(220,38,38,0.18),inset_0_1px_0_rgba(255,255,255,0.75)] hover:border-red-600 hover:shadow-[0_14px_26px_-6px_rgba(220,38,38,0.38),0_6px_10px_-3px_rgba(220,38,38,0.22)]'
                    : 'bg-gradient-to-b from-lime-100 via-lime-200/90 to-lime-300/80 border-2 border-lime-500 border-b-[4px] border-b-lime-600 shadow-[0_10px_22px_-6px_rgba(101,163,13,0.32),0_4px_8px_-2px_rgba(101,163,13,0.18),inset_0_1px_0_rgba(255,255,255,0.8)] hover:border-lime-600 hover:shadow-[0_14px_26px_-6px_rgba(101,163,13,0.38),0_6px_10px_-3px_rgba(101,163,13,0.22)]'
                }`}
              >
                <div
                  className={`flex items-center justify-between text-[11px] font-bold mb-1 ${
                    isAtOrBelowMinStock ? 'text-red-900' : 'text-lime-900'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    {isAtOrBelowMinStock ? (
                      <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-500 opacity-85" />
                        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-red-600" />
                      </span>
                    ) : (
                      <span
                        className="inline-flex h-2 w-2 rounded-full bg-lime-600 shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <span>Stok vs Batas Min</span>
                  </span>
                  <span
                    className={`font-mono-num text-[10.5px] font-bold px-1.5 py-0.5 rounded border shadow-2xs whitespace-nowrap shrink-0 ${
                      isAtOrBelowMinStock
                        ? 'bg-white/90 text-red-900 border-red-400'
                        : 'bg-white/90 text-lime-900 border-lime-400'
                    }`}
                  >
                    Min {stockEndurance.safetyStockTons.toLocaleString('id-ID')} T
                  </span>
                </div>
                <div className="flex items-baseline gap-1.5">
                  <span
                    className={`text-xl font-black font-mono-num ${
                      isAtOrBelowMinStock ? 'text-red-950' : 'text-lime-950'
                    }`}
                  >
                    {stockEndurance.currentStockTons.toLocaleString('id-ID', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                  <span
                    className={`text-xs font-bold ${
                      isAtOrBelowMinStock ? 'text-red-900' : 'text-lime-900'
                    }`}
                  >
                    Ton
                  </span>
                </div>
                {/* Visual Gauge Bar with Safety Threshold Marker */}
                <div
                  className={`relative w-full h-2.5 rounded-full mt-2 overflow-visible ${
                    isAtOrBelowMinStock
                      ? 'bg-white/85 border border-red-300'
                      : 'bg-white/85 border border-lime-400'
                  }`}
                >
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      isAtOrBelowMinStock || stockEndurance.statusLevel === 'CRITICAL'
                        ? 'bg-red-600'
                        : stockEndurance.statusLevel === 'WARNING'
                          ? 'bg-amber-500'
                          : 'bg-lime-600'
                    }`}
                    style={{ width: `${stockEndurance.stockRatioPct}%` }}
                  />
                  {stockEndurance.safetyMarkerPct > 0 && (
                    <div
                      className={`absolute -top-0.5 bottom-0 w-0.5 h-3.5 rounded-full ${
                        isAtOrBelowMinStock ? 'bg-red-950' : 'bg-lime-950'
                      }`}
                      style={{ left: `${stockEndurance.safetyMarkerPct}%` }}
                      title={`Batas Minimum: ${stockEndurance.safetyStockTons.toLocaleString('id-ID')} Ton`}
                    />
                  )}
                </div>
                <div className="mt-1.5 text-[10.5px] font-mono-num font-bold">
                  {isAtOrBelowMinStock ? (
                    <span className="text-red-950">
                      {stockEndurance.diffFromSafetyTons < 0
                        ? `${stockEndurance.diffFromSafetyTons.toLocaleString('id-ID', { maximumFractionDigits: 2 })} T di bawah batas min`
                        : 'Tepat di batas minimum stok'}
                    </span>
                  ) : (
                    <span className="text-lime-950">
                      +{stockEndurance.diffFromSafetyTons.toLocaleString('id-ID', { maximumFractionDigits: 2 })} T di atas batas min
                    </span>
                  )}
                </div>
              </div>
            );
          })()}

          {/* Metric 4: Active PO Buffer Projection */}
          <div className="bg-gradient-to-b from-white via-white to-slate-50/90 border border-slate-300/90 border-b-[4px] border-b-slate-300 rounded-xl p-3.5 shadow-[0_10px_22px_-6px_rgba(15,23,42,0.16),0_4px_8px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.95)] hover:-translate-y-0.5 hover:shadow-[0_14px_26px_-6px_rgba(15,23,42,0.2),0_6px_10px_-3px_rgba(15,23,42,0.1),inset_0_1px_0_rgba(255,255,255,1)] transition-all duration-200">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 mb-1">
              <span>Sisa Kuota PO Aktif</span>
              <Warehouse className="w-3.5 h-3.5 text-amber-600" />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-xl font-black font-mono-num text-amber-800">
                +{stockEndurance.remainingActivePoTons.toLocaleString('id-ID', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </span>
              <span className="text-xs font-bold text-slate-600">Ton</span>
            </div>
            <div className="mt-1.5 text-[10.5px] text-slate-600 flex items-center justify-between gap-2">
              {stockEndurance.projectedDaysWithActivePo !== null ? (
                <span>
                  Total + PO:{' '}
                  <strong className="font-mono-num text-slate-900">
                    ±{stockEndurance.projectedDaysWithActivePo.toLocaleString('id-ID', {
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 1,
                    })}{' '}
                    Hari
                  </strong>
                </span>
              ) : (
                <span>Dari {activePoOverview.activeCount} PO aktif</span>
              )}
              <button
                type="button"
                onClick={() => onNavigate('po')}
                className="text-amber-800 hover:text-amber-950 font-bold underline cursor-pointer shrink-0"
              >
                Menu PO →
              </button>
            </div>
          </div>
        </div>

        {/* Line Chart: Tren Saldo Stok vs Pemakaian */}
        <StockVsUsageLineChart
          series={stockVsUsageSeries}
          safetyStockTons={stockEndurance.safetyStockTons}
          usageWindow={stockSafetyConfig.usageWindow}
          periodMode={stockChartPeriod}
          onChangePeriodMode={setStockChartPeriod}
          dailyRange={stockChartDailyRange}
          onChangeDailyRange={setStockChartDailyRange}
          monthlyRange={stockChartMonthlyRange}
          onChangeMonthlyRange={setStockChartMonthlyRange}
          yearlySelection={stockChartYearlySelection}
          onChangeYearlySelection={setStockChartYearlySelection}
          onOpenOutgoing={() => onNavigate('coal-outgoing')}
        />

        {/* Actionable Reorder / Critical Alert Strip */}
        {stockEndurance.alertMessage && (
          <div
            className={`rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs ${
              stockEndurance.statusLevel === 'CRITICAL'
                ? 'bg-red-100 border-2 border-red-500 text-red-950'
                : 'bg-amber-50 border border-amber-300 text-amber-900'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle
                className={`w-4 h-4 shrink-0 ${
                  stockEndurance.statusLevel === 'CRITICAL' ? 'text-red-600' : 'text-amber-700'
                }`}
              />
              <span className="font-semibold leading-snug">{stockEndurance.alertMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('po')}
              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer shrink-0 ${
                stockEndurance.statusLevel === 'CRITICAL'
                  ? 'bg-rose-600 hover:bg-rose-700 text-white'
                  : 'bg-amber-500 hover:bg-amber-600 text-slate-950'
              }`}
            >
              <span>Buka Purchase Order</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* NOTIFIKASI PERINGATAN: JADWAL KIRIMAN BELUM ADA KEDATANGAN DI POS SECURITY */}
      {/* ========================================================================= */}
      {overdueDeliveryAlerts.length > 0 && (
        <div className="bg-amber-50/95 border-2 border-amber-400 rounded-xl p-4 sm:p-5 shadow-sm space-y-3.5 transition-all">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5 text-amber-700 animate-pulse" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-bold text-amber-950 tracking-wide">
                    Peringatan: Jadwal Kiriman Belum Ada Kedatangan di Pos Security
                  </h3>
                  {overdueDaysCount > 0 && (
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800 border border-rose-300 shadow-xs flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-rose-600 animate-ping" />
                      {overdueDaysCount} Pengiriman Terlambat
                    </span>
                  )}
                  {todayDueCount > 0 && (
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-300 shadow-xs">
                      {todayDueCount} Jadwal Hari Ini Menunggu
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
              <button
                type="button"
                onClick={() => setIsAlertExpanded(!isAlertExpanded)}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-amber-100 text-amber-950 text-xs font-bold rounded-lg border border-amber-300 transition-colors shadow-xs cursor-pointer"
              >
                <span>{isAlertExpanded ? 'Tutup Rincian' : `Lihat Rincian (${overdueDeliveryAlerts.length})`}</span>
                {isAlertExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>

              <button
                type="button"
                onClick={() => onNavigate('schedules')}
                className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold rounded-lg transition-colors shadow-xs cursor-pointer"
              >
                Kelola Jadwal
              </button>
            </div>
          </div>

          {/* Rincian Daftar Jadwal yang Belum Check-in di Pos Security */}
          {isAlertExpanded && (
            <div className="pt-2 border-t border-amber-200/80 space-y-2.5">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
                {overdueDeliveryAlerts.map((sch) => {
                  const ritColorSlot = ((sch.dailyRitIndex - 1) % 3) + 1;
                  const ritBadgeClass =
                    ritColorSlot === 1
                      ? 'bg-amber-100 text-amber-900 border-amber-300'
                      : ritColorSlot === 2
                        ? 'bg-sky-100 text-sky-900 border-sky-300'
                        : 'bg-indigo-100 text-indigo-900 border-indigo-300';

                  return (
                  <div
                    key={sch.id}
                    className={`p-3.5 rounded-xl border border-b-[4px] space-y-2 hover:-translate-y-0.5 transition-all duration-200 ${
                      sch.isOverdue
                        ? 'bg-gradient-to-b from-white via-white to-rose-50/50 border-rose-300 border-b-rose-400 shadow-[0_10px_22px_-6px_rgba(225,29,72,0.18),0_4px_8px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.95)] hover:border-rose-400 hover:border-b-rose-500 hover:shadow-[0_14px_26px_-6px_rgba(225,29,72,0.24),0_6px_10px_-3px_rgba(15,23,42,0.1)]'
                        : 'bg-gradient-to-b from-white via-white to-amber-50/45 border-amber-300 border-b-amber-400 shadow-[0_10px_22px_-6px_rgba(217,119,6,0.18),0_4px_8px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.95)] hover:border-amber-400 hover:border-b-amber-500 hover:shadow-[0_14px_26px_-6px_rgba(217,119,6,0.24),0_6px_10px_-3px_rgba(15,23,42,0.1)]'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1 flex-wrap">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-extrabold font-mono-num border shadow-2xs shrink-0 ${ritBadgeClass}`}
                            title={sch.ritInfo.ritRemarks}
                          >
                            {sch.ritInfo.ritCategory}
                          </span>
                          {sch.dailyRitTotal > 1 && sch.dailyRitIndex !== sch.ritInfo.ritNumber && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200 font-mono-num shrink-0">
                              Rit {sch.dailyRitIndex}/{sch.dailyRitTotal}
                            </span>
                          )}
                        </div>
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold tracking-wide border shadow-xs shrink-0 ${
                          sch.isOverdue
                            ? 'bg-rose-50 text-rose-800 border-rose-300 font-bold'
                            : 'bg-amber-50 text-amber-900 border-amber-300 font-bold'
                        }`}>
                          {sch.isOverdue ? `Terlambat ${sch.diffDays} Hari` : 'Jadwal Hari Ini (Belum Tiba)'}
                        </span>
                      </div>

                      <div className="min-w-0">
                        <div className="text-xs font-mono font-bold text-amber-900">
                          PO: {sch.poNumber}
                        </div>
                        <div className="text-xs font-bold text-slate-900 truncate" title={sch.supplierName}>
                          {sch.supplierName}
                        </div>
                      </div>
                    </div>

                    <div className="text-[11px] text-slate-600 space-y-0.5 pt-1 border-t border-slate-100">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1 text-slate-500 shrink-0">
                          <Calendar className="w-3 h-3 text-amber-600" />
                          <span>Tanggal Seharusnya:</span>
                        </span>
                        <strong className="text-slate-900 font-mono-num font-bold">{sch.formattedEtaDate}</strong>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 shrink-0">Urutan Ritase:</span>
                        <strong className="text-slate-900 font-mono-num font-bold text-right">
                          {sch.ritInfo.ritCategory}
                        </strong>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 shrink-0">Estimasi Muatan:</span>
                        <strong className="text-slate-900 font-mono-num font-bold text-right">
                          {(Number(sch.estimatedTonnage) / 1000).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Ton ({Number(sch.estimatedTonnage).toLocaleString('id-ID')} Kg · {sch.estimatedTruckCount || 1} Truk)
                        </strong>
                      </div>
                      {sch.originMine && (
                        <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
                          <span className="shrink-0">Asal Tambang:</span>
                          <span className="text-slate-700 truncate text-right">{sch.originMine}</span>
                        </div>
                      )}
                    </div>

                    <div className="pt-2 flex items-center justify-end gap-1.5 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => {
                          if (onCheckInSchedule) {
                            onCheckInSchedule(sch);
                          } else {
                            onNavigate('security');
                          }
                        }}
                        className="w-full py-1.5 px-2 bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold rounded-lg flex items-center justify-center gap-1 border-b-2 border-amber-700/70 shadow-xs cursor-pointer transition-colors"
                        title="Langsung Check-In armada ini di Pos Security"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Check-In di Pos Security</span>
                      </button>
                    </div>
                  </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* MONITORING OUTSTANDING PO & TOLERANSI (+/- 5%): NETTO AKTUAL VS QTY PO    */}
      {/* ========================================================================= */}
      <div className="po-coffee-card rounded-2xl overflow-hidden">
        {/* Garis Aksen Kopi Degradasi di Bagian Atas Panel */}
        <div
          className={`h-1.5 w-full bg-gradient-to-r ${
            poToleranceStats.over5Count > 0
              ? 'from-[#5c361c] via-[#b45309] to-rose-500'
              : poToleranceStats.under5Count > 0
                ? 'from-[#5c361c] via-[#9a6234] to-[#cfa072]'
                : 'from-[#5c361c] via-[#8c5a32] to-emerald-500'
          }`}
        />

        {/* Header Judul Khusus dengan Gradasi Coklat Muda Kopi */}
        <div className="po-coffee-header flex flex-col xl:flex-row xl:items-center justify-between gap-3 px-5 py-4">
          <div className="flex items-start gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 mt-0.5 border shadow-2xs ${
                poToleranceStats.over5Count > 0
                  ? 'bg-gradient-to-br from-[#fffaf5] to-rose-100/90 border-rose-300'
                  : poToleranceStats.under5Count > 0
                    ? 'bg-gradient-to-br from-[#fffaf4] to-[#e6c9ab] border-[#c4966c]'
                    : 'bg-gradient-to-br from-[#fffaf5] to-emerald-100/90 border-emerald-300'
              }`}
            >
              {poToleranceStats.over5Count > 0 ? (
                <AlertTriangle className="w-5 h-5 text-rose-600" />
              ) : poToleranceStats.under5Count > 0 ? (
                <Scale className="w-5 h-5 text-[#7c4821]" />
              ) : (
                <CheckCircle2 className="w-5 h-5 text-emerald-700" />
              )}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <h3 className="text-base font-black text-[#3b2110] tracking-wide uppercase">
                  Monitoring Outstanding PO &amp; Toleransi (±5%)
                </h3>
                <span aria-hidden="true" className="text-[#b8926e] hidden sm:inline">
                  |
                </span>
                {poToleranceStats.over5Count > 0 ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-700 font-mono-num">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    {poToleranceStats.over5Count} PO Melebihi +5%
                  </span>
                ) : poToleranceStats.under5Count > 0 ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#78441e] font-mono-num">
                    <Clock className="w-3.5 h-3.5 shrink-0 text-[#8c5227]" />
                    {poToleranceStats.under5Count} PO Masih Outstanding (&gt; 5%)
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-800 font-mono-num">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    Semua PO Dalam Toleransi (±5%)
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Filter Cepat Status Toleransi & Supplier */}
          {poOutstandingToleranceList.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="inline-flex flex-wrap items-center bg-[#dfc2a4]/75 border border-[#c69d75] rounded-xl p-1 text-[11px] gap-0.5 shadow-2xs">
                <button
                  type="button"
                  onClick={() => setToleranceTypeFilter('ALL')}
                  className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer whitespace-nowrap ${
                    toleranceTypeFilter === 'ALL'
                      ? 'bg-[#fffcf8] text-[#3b2110] shadow-xs ring-1 ring-[#c2976d]'
                      : 'text-[#5b3b23] hover:text-[#3b2110] hover:bg-[#fffaf4]/70'
                  }`}
                >
                  Semua ({poOutstandingToleranceList.length})
                </button>
                <button
                  type="button"
                  onClick={() => setToleranceTypeFilter('UNDER_5')}
                  className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer whitespace-nowrap ${
                    toleranceTypeFilter === 'UNDER_5'
                      ? 'bg-amber-500 text-slate-950 shadow-xs'
                      : 'text-[#5b3b23] hover:text-[#3b2110] hover:bg-[#fffaf4]/70'
                  }`}
                >
                  Kurang &gt;5% ({poToleranceStats.under5Count})
                </button>
                <button
                  type="button"
                  onClick={() => setToleranceTypeFilter('WITHIN_5')}
                  className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer whitespace-nowrap ${
                    toleranceTypeFilter === 'WITHIN_5'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-[#5b3b23] hover:text-[#3b2110] hover:bg-[#fffaf4]/70'
                  }`}
                >
                  Toleransi ±5% ({poToleranceStats.within5Count})
                </button>
                <button
                  type="button"
                  onClick={() => setToleranceTypeFilter('OVER_5')}
                  className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer whitespace-nowrap ${
                    toleranceTypeFilter === 'OVER_5'
                      ? 'bg-rose-600 text-white shadow-xs'
                      : 'text-[#5b3b23] hover:text-[#3b2110] hover:bg-[#fffaf4]/70'
                  }`}
                >
                  Lebih &gt;+5% ({poToleranceStats.over5Count})
                </button>
              </div>

              {toleranceSupplierOptions.length > 1 && (
                <div className="relative flex items-center">
                  <Building2 className="w-3.5 h-3.5 text-[#8c5227] absolute left-2.5 pointer-events-none" />
                  <select
                    aria-label="Filter Supplier Outstanding PO"
                    value={toleranceSupplierFilter}
                    onChange={(e) => setToleranceSupplierFilter(e.target.value)}
                    className="bg-[#fffcf8] border border-[#c69d75] hover:border-[#9e683a] focus:border-[#8c5227] rounded-xl pl-8 pr-6 py-1.5 text-[11px] font-semibold text-[#3b2110] focus:outline-none cursor-pointer max-w-[220px]"
                  >
                    <option value="">Semua Supplier ({toleranceSupplierOptions.length})</option>
                    {toleranceSupplierOptions.map((sup) => (
                      <option key={sup} value={sup}>
                        {sup}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Body Panel: Ringkasan KPI & Tabel Data */}
        <div className="p-5 space-y-4">
          {/* 4 Kartu Ringkasan Outstanding PO vs Netto Aktual — Nuansa Coklat Muda Kopi Degradasi */}
          {poOutstandingToleranceList.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 text-xs">
              {/* KPI 1: Total QTY PO */}
              <div className="po-coffee-kpi-latte px-4 py-3.5 rounded-xl border flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10.5px] font-bold uppercase tracking-wide text-[#6b4426]">
                    Total QTY PO Keseluruhan
                  </span>
                  <FileText className="w-4 h-4 text-[#8c5a32] shrink-0" />
                </div>
                <div className="font-mono-num font-black text-slate-900 text-lg sm:text-xl tracking-tight mt-1.5">
                  {poToleranceStats.totalTargetKg.toLocaleString('id-ID')}{' '}
                  <span className="text-xs font-bold text-slate-500">Kg</span>
                </div>
                <div className="text-[11px] font-mono-num text-[#6b482c] mt-1 pt-1.5 border-t border-[#d8bca0]/80">
                  <span className="font-semibold text-[#3b2110]">
                    {(poToleranceStats.totalTargetKg / 1000).toLocaleString('id-ID', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}{' '}
                    Ton
                  </span>{' '}
                  · {poOutstandingToleranceList.length} PO Terdaftar
                </div>
              </div>

              {/* KPI 2: Total Netto Timbang Aktual */}
              <div className="po-coffee-kpi-netto px-4 py-3.5 rounded-xl border flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10.5px] font-bold uppercase tracking-wide text-emerald-800">
                    Total Netto Timbang Aktual
                  </span>
                  <Scale className="w-4 h-4 text-emerald-600 shrink-0" />
                </div>
                <div className="font-mono-num font-black text-emerald-800 text-lg sm:text-xl tracking-tight mt-1.5">
                  {poToleranceStats.totalActualNettoKg.toLocaleString('id-ID')}{' '}
                  <span className="text-xs font-bold text-emerald-700/80">Kg</span>
                </div>
                <div className="mt-1.5 space-y-1">
                  <div className="w-full h-1.5 bg-emerald-100 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 transition-all"
                      style={{ width: `${Math.min(100, Math.max(0, poToleranceStats.overallPct))}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono-num text-emerald-800">
                    <span>
                      {(poToleranceStats.totalActualNettoKg / 1000).toLocaleString('id-ID', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}{' '}
                      Ton
                    </span>
                    <span className="font-extrabold">Realisasi {poToleranceStats.overallPct.toFixed(2)}%</span>
                  </div>
                </div>
              </div>

              {/* KPI 3: Sisa Outstanding PO */}
              <div
                className="po-coffee-kpi-caramel px-4 py-3.5 rounded-xl border flex flex-col justify-between"
                title="Hanya menjumlahkan sisa PO dengan nominal minimal 33.000 Kg (33 Ton / 1 Rit)"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10.5px] font-bold uppercase tracking-wide text-[#73411d]">
                    Sisa Outstanding PO
                  </span>
                  <Clock className="w-4 h-4 text-[#9a5c2a] shrink-0" />
                </div>
                <div className="font-mono-num font-black text-[#4a2710] text-lg sm:text-xl tracking-tight mt-1.5">
                  {poToleranceStats.totalOutstandingKg.toLocaleString('id-ID')}{' '}
                  <span className="text-xs font-bold text-[#7d4e29]">Kg</span>
                </div>
                <div className="text-[11px] font-mono-num text-[#6d4222] mt-1 pt-1.5 border-t border-[#d4ae86]/75 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <span>
                    {(poToleranceStats.totalOutstandingKg / 1000).toLocaleString('id-ID', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}{' '}
                    Ton
                  </span>
                  <span aria-hidden="true" className="text-[#b8875b]">·</span>
                  <span className="font-extrabold text-sky-900">
                    Est. {poToleranceStats.totalEstimatedRits.toLocaleString('id-ID')} Rit
                  </span>
                  <span className="text-[10px] text-[#7d4e29]">(@33.000 Kg)</span>
                </div>
                {poToleranceStats.excludedSmallRemainingCount > 0 && (
                  <div className="text-[10px] font-medium text-[#7d4e29] mt-1">
                    {poToleranceStats.excludedSmallRemainingCount} PO sisa &lt;33.000 Kg tidak dihitung
                  </div>
                )}
              </div>

              {/* KPI 4: Status Toleransi PO (±5%) */}
              <div
                className={`px-4 py-3.5 rounded-xl border flex flex-col justify-between ${
                  poToleranceStats.over5Count > 0
                    ? 'bg-gradient-to-b from-[#fffaf5] via-rose-50/80 to-rose-100/90 border-rose-300 border-b-[4px] border-b-rose-400 shadow-[0_10px_22px_-6px_rgba(225,29,72,0.18),0_4px_8px_-2px_rgba(15,23,42,0.07),inset_0_1px_0_rgba(255,255,255,0.9)] hover:-translate-y-0.5 hover:shadow-[0_14px_26px_-6px_rgba(225,29,72,0.24),0_6px_10px_-3px_rgba(15,23,42,0.1)] transition-all duration-200'
                    : 'po-coffee-kpi-mocha'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-[10.5px] font-bold uppercase tracking-wide ${
                      poToleranceStats.over5Count > 0 ? 'text-rose-900' : 'text-[#6b4426]'
                    }`}
                  >
                    Status Toleransi PO (±5%)
                  </span>
                  <CheckCircle2
                    className={`w-4 h-4 shrink-0 ${
                      poToleranceStats.over5Count > 0 ? 'text-rose-600' : 'text-[#8c5a32]'
                    }`}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2 mt-1.5 font-mono-num">
                  <div className="rounded-lg bg-gradient-to-b from-white to-emerald-50/90 border border-emerald-200/90 border-b-2 border-b-emerald-300 px-2.5 py-1.5 shadow-2xs">
                    <div className="text-base font-black text-emerald-800 leading-tight">
                      {poToleranceStats.within5Count}
                    </div>
                    <div className="text-[10px] font-bold text-emerald-700">PO Aman (±5%)</div>
                  </div>
                  <div className="rounded-lg bg-gradient-to-b from-white to-rose-50/90 border border-rose-200/90 border-b-2 border-b-rose-300 px-2.5 py-1.5 shadow-2xs">
                    <div className="text-base font-black text-rose-800 leading-tight">
                      {poToleranceStats.over5Count}
                    </div>
                    <div className="text-[10px] font-bold text-rose-700">PO Lebih (&gt;+5%)</div>
                  </div>
                </div>
                <div className="text-[10.5px] text-[#6b482c] mt-1.5">
                  Rentang tutup PO ideal: <strong className="text-[#3b2110]">95% – 105%</strong> QTY PO
                </div>
              </div>
            </div>
          )}

          {/* Tabel Monitoring Outstanding PO & Toleransi (+/- 5%) */}
          <div className="overflow-x-auto rounded-xl border border-[#cfa982] bg-[#fffcf8] shadow-2xs">
            <table className="po-coffee-table w-full text-left text-xs border-collapse">
              <thead className="font-bold uppercase text-[10.5px] tracking-wide">
                <tr>
                  <th className="py-3 px-3.5 whitespace-nowrap">No. PO &amp; Supplier</th>
                  <th className="py-3 px-3.5 text-right whitespace-nowrap">QTY PO Keseluruhan</th>
                  <th className="py-3 px-3.5 text-right whitespace-nowrap">Netto Timbang Aktual</th>
                  <th className="py-3 px-3.5 text-center whitespace-nowrap">Ritase Aktual Selesai</th>
                  <th className="py-3 px-3.5 text-right whitespace-nowrap">Sisa / Selisih PO</th>
                  <th className="py-3 px-3.5 text-right whitespace-nowrap">Realisasi &amp; Selisih (%)</th>
                  <th className="py-3 px-3.5 whitespace-nowrap">Status Toleransi (±5%)</th>
                  <th className="py-3 px-3.5 text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80">
                {filteredPoToleranceList.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-7 px-4 text-center bg-slate-50/70">
                      <div className="inline-flex items-center gap-2 text-slate-700 font-bold text-xs">
                        <FileText className="w-4 h-4 text-amber-600 shrink-0" />
                        <span>
                          {poOutstandingToleranceList.length === 0
                            ? 'Belum ada data Purchase Order (PO) yang terdaftar untuk dipantau.'
                            : 'Tidak ada data PO yang cocok dengan filter status/supplier di atas.'}
                        </span>
                      </div>
                    </td>
                  </tr>
                ) : (
                  paginatedPoToleranceList.map((item) => {
                    const {
                      po,
                      targetQtyKg,
                      tolPct,
                      minAllowedKg,
                      maxAllowedKg,
                      actualNettoKg,
                      remainingKg,
                      varianceKg,
                      realizationPct,
                      variancePct,
                      toleranceBand,
                      needToMinTolKg,
                      excessOverMaxTolKg,
                      excessOverMaxTolPct,
                      receivedRitCount,
                      scheduledRitCount,
                      completedExitRitCount,
                      completedExitNettoKg,
                      lastDeliveryIso,
                      receipts,
                    } = item;

                    const isExpanded = expandedPoToleranceId === po.id;
                    const progressWidth = Math.min(100, Math.max(0, realizationPct));
                    const rowBgClass =
                      toleranceBand === 'OVER_5'
                        ? 'bg-gradient-to-r from-rose-50/35 via-white to-rose-50/25'
                        : toleranceBand === 'WITHIN_5'
                          ? 'bg-gradient-to-r from-emerald-50/30 via-white to-emerald-50/25'
                          : 'bg-gradient-to-r from-slate-50/40 via-white to-amber-50/25';

                    const lastDeliveryLabel = lastDeliveryIso
                      ? new Date(lastDeliveryIso).toLocaleDateString('id-ID', {
                          day: '2-digit',
                          month: '2-digit',
                          year: 'numeric',
                        })
                      : '-';

                    return (
                      <React.Fragment key={po.id}>
                        <tr className={`po-coffee-row ${rowBgClass} transition-colors`}>
                          {/* 1. NO. PO & SUPPLIER */}
                          <td className="py-3.5 px-3.5 align-middle">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono text-xs font-black text-[#6b3c19] bg-[#f5e3cf] px-2 py-0.5 rounded-md border border-[#cfa57c]">
                                {po.poNumber}
                              </span>
                              {(() => {
                                const poSummary = computePoOperationalSummary(
                                  po,
                                  schedules,
                                  transactions
                                );
                                const isAutoClosed = poSummary.isClosedByQuota;
                                const isOnProgressPo = poSummary.isOnProgressPo;
                                const isWaitProgressPo = poSummary.isWaitProgressPo;
                                const statusLabel = poSummary.displayStatus;
                                return (
                                  <span
                                    className={`text-[10px] font-extrabold tracking-wider ${
                                      isAutoClosed
                                        ? 'px-2 py-0.5 rounded-md bg-slate-200/85 text-slate-700 border border-slate-300'
                                        : isOnProgressPo
                                          ? 'px-2 py-0.5 rounded-md bg-sky-50 text-sky-800 border border-sky-300'
                                          : isWaitProgressPo
                                            ? 'px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-300'
                                            : po.status === 'ACTIVE'
                                              ? 'uppercase text-emerald-700'
                                              : po.status === 'HOLD'
                                                ? 'uppercase text-amber-700'
                                                : 'uppercase text-slate-500'
                                    }`}
                                    title={
                                      poSummary.isClosedByAllRitsDone
                                        ? `Otomatis Close PO: seluruh jadwal ritase sudah selesai (${poSummary.completedRits}/${poSummary.totalScheduledRits} rit) dan realisasi mencapai batas toleransi (${poSummary.progressPct.toFixed(1)}%)`
                                        : isAutoClosed && po.status !== 'CLOSED'
                                          ? `Otomatis Close PO: sisa stok (${remainingKg.toLocaleString('id-ID')} Kg) sudah habis / kurang dari 1 rit (33.000 Kg)`
                                          : isOnProgressPo
                                            ? `On Progress: progress realisasi sudah berjalan (${poSummary.progressPct.toFixed(1)}%) dan kuota PO masih belum close`
                                            : isWaitProgressPo
                                              ? poSummary.progressPct > 0
                                                ? poSummary.isVendorShiftedToOtherPo
                                                  ? `Wait Progress: realisasi ${poSummary.progressPct.toFixed(1)}% (sisa ${remainingKg.toLocaleString('id-ID')} Kg, belum mencapai batas toleransi ${poSummary.minClosePct}%), kedatangan saat ini berjalan di PO lain untuk vendor yang sama`
                                                  : `Wait Progress: realisasi ${poSummary.progressPct.toFixed(1)}% (sisa ${remainingKg.toLocaleString('id-ID')} Kg, belum mencapai batas toleransi ${poSummary.minClosePct}%), menunggu jadwal/kedatangan lanjutan`
                                                : 'Wait Progress: progress realisasi masih 0%'
                                              : undefined
                                    }
                                  >
                                    {statusLabel}
                                  </span>
                                );
                              })()}
                            </div>
                            <div
                              className="text-[13px] font-extrabold text-[#361e0f] mt-1.5 max-w-[240px] truncate"
                              title={po.supplierName}
                            >
                              {po.supplierName}
                            </div>
                            {(scheduledRitCount > 0 || Boolean(lastDeliveryIso)) && (
                              <div className="text-[10.5px] text-[#785337] font-mono-num mt-0.5">
                                {scheduledRitCount > 0 ? `${scheduledRitCount} Jadwal` : ''}
                                {scheduledRitCount > 0 && lastDeliveryIso ? ' · ' : ''}
                                {lastDeliveryIso ? `Terakhir ${lastDeliveryLabel}` : ''}
                              </div>
                            )}
                          </td>

                          {/* 2. QTY PO KESELURUHAN */}
                          <td className="py-3.5 px-3.5 align-middle text-right font-mono-num whitespace-nowrap">
                            <div className="inline-block text-right rounded-lg bg-gradient-to-br from-[#fffcf8] to-[#f2e2cf] border border-[#d6b696] px-3 py-2">
                              <div className="text-[13.5px] font-black text-[#3b2110] leading-tight">
                                {targetQtyKg.toLocaleString('id-ID')} Kg
                              </div>
                              <div className="text-[11px] font-bold text-slate-600 mt-0.5">
                                {(targetQtyKg / 1000).toLocaleString('id-ID', {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                })}{' '}
                                Ton
                              </div>
                              <div
                                className="text-[9.5px] text-slate-500 mt-0.5"
                                title={`Rentang toleransi ±${tolPct}%: ${Math.round(minAllowedKg).toLocaleString('id-ID')} Kg s/d ${Math.round(maxAllowedKg).toLocaleString('id-ID')} Kg`}
                              >
                                ±{tolPct}%: {(minAllowedKg / 1000).toFixed(1)}–{(maxAllowedKg / 1000).toFixed(1)} T
                              </div>
                            </div>
                          </td>

                          {/* 3. NETTO TIMBANG AKTUAL + PROGRESS BAR */}
                          <td className="py-3.5 px-3.5 align-middle text-right font-mono-num whitespace-nowrap min-w-[185px]">
                            <div className="rounded-lg bg-gradient-to-br from-emerald-50/70 to-teal-50/45 border border-emerald-200/75 px-3 py-2">
                              <div className="text-[13.5px] font-black text-emerald-800 leading-tight">
                                {actualNettoKg.toLocaleString('id-ID')} Kg
                              </div>
                              <div className="text-[11px] font-bold text-emerald-700 mt-0.5">
                                {(actualNettoKg / 1000).toLocaleString('id-ID', {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                })}{' '}
                                Ton
                              </div>
                              <div className="w-full h-2.5 bg-slate-200/90 rounded-full overflow-hidden mt-2 relative">
                                <div
                                  className={`h-full rounded-full transition-all bg-gradient-to-r ${
                                    toleranceBand === 'OVER_5'
                                      ? 'from-rose-500 to-rose-600'
                                      : toleranceBand === 'WITHIN_5'
                                        ? 'from-emerald-500 to-teal-500'
                                        : 'from-amber-400 to-amber-500'
                                  }`}
                                  style={{ width: `${progressWidth}%` }}
                                />
                                {/* Penanda garis batas toleransi bawah 95% */}
                                <div
                                  className="absolute top-0 bottom-0 w-0.5 bg-slate-800/65"
                                  style={{ left: `${Math.max(0, Math.min(100, 100 - tolPct))}%` }}
                                  title={`Batas bawah toleransi -${tolPct}% (${100 - tolPct}%)`}
                                />
                              </div>
                            </div>
                          </td>

                          {/* 4. RITASE AKTUAL SELESAI & KELUAR (PER NO. PO & SUPPLIER) */}
                          <td className="py-3.5 px-3.5 align-middle text-center font-mono-num whitespace-nowrap">
                            {(() => {
                              const completedExitTons = completedExitNettoKg / 1000;
                              const isAllScheduledDone =
                                scheduledRitCount > 0 && completedExitRitCount >= scheduledRitCount;
                              return (
                                <div
                                  className={`inline-block text-center rounded-lg border px-3 py-2 min-w-[125px] ${
                                    isAllScheduledDone
                                      ? 'bg-gradient-to-br from-emerald-50/90 to-teal-50/70 border-emerald-300'
                                      : completedExitRitCount > 0
                                        ? 'bg-gradient-to-br from-[#fffcf8] to-[#f4ebe0] border-[#cfa982]'
                                        : 'bg-gradient-to-br from-slate-50 to-slate-100/70 border-slate-300/80'
                                  }`}
                                  title={`PO ${po.poNumber} (${po.supplierName}): ${completedExitRitCount} Rit sudah selesai kedatangan dan truck sudah keluar Gate Out (${completedExitTons.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Ton)`}
                                >
                                  <div
                                    className={`text-[14px] font-black leading-tight ${
                                      isAllScheduledDone
                                        ? 'text-emerald-800'
                                        : completedExitRitCount > 0
                                          ? 'text-[#4a2b16]'
                                          : 'text-slate-500'
                                    }`}
                                  >
                                    {completedExitRitCount.toLocaleString('id-ID')} Rit
                                  </div>
                                  <div
                                    className={`text-[10px] font-bold mt-0.5 font-sans ${
                                      isAllScheduledDone
                                        ? 'text-emerald-700'
                                        : completedExitRitCount > 0
                                          ? 'text-[#7c441c]'
                                          : 'text-slate-500'
                                    }`}
                                  >
                                    Selesai &amp; Keluar
                                  </div>
                                  <div
                                    className={`text-[10px] font-semibold mt-0.5 pt-0.5 border-t ${
                                      isAllScheduledDone
                                        ? 'text-emerald-700 border-emerald-200'
                                        : completedExitRitCount > 0
                                          ? 'text-slate-600 border-[#e2cbb3]'
                                          : 'text-slate-500 border-slate-200'
                                    }`}
                                  >
                                    {scheduledRitCount > 0
                                      ? `${completedExitRitCount}/${scheduledRitCount} Jadwal`
                                      : `${completedExitTons.toLocaleString('id-ID', {
                                          minimumFractionDigits: 2,
                                          maximumFractionDigits: 2,
                                        })} Ton`}
                                  </div>
                                </div>
                              );
                            })()}
                          </td>

                          {/* 4. SISA / SELISIH PO */}
                          <td className="py-3.5 px-3.5 align-middle text-right font-mono-num whitespace-nowrap">
                            {remainingKg > 0 ? (
                              <div className="inline-block text-right rounded-lg bg-gradient-to-br from-amber-50/75 via-amber-50/40 to-sky-50/60 border border-amber-200/80 px-3 py-2">
                                <div className="text-[13.5px] font-black text-amber-900 leading-tight">
                                  Sisa {remainingKg.toLocaleString('id-ID')} Kg
                                </div>
                                <div className="text-[10.5px] font-bold text-amber-800/90 mt-0.5">
                                  ({(remainingKg / 1000).toLocaleString('id-ID', {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 2,
                                  })}{' '}
                                  Ton kurang)
                                </div>
                                {remainingKg >= MIN_OUTSTANDING_PO_KG ? (
                                  <div
                                    className="mt-1.5 pt-1 border-t border-amber-200/70 text-[10.5px] font-extrabold text-sky-900"
                                    title={`Estimasi sisa rit = ${remainingKg.toLocaleString('id-ID')} Kg ÷ 33.000 Kg/Rit = ${(remainingKg / MIN_OUTSTANDING_PO_KG).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Rit (dibulatkan ke bawah sesuai kuota penuh @33.000 Kg/Rit)`}
                                  >
                                    <span>Est. {Math.floor(remainingKg / MIN_OUTSTANDING_PO_KG)} Rit</span>{' '}
                                    <span className="font-semibold text-sky-700">
                                      ({(remainingKg / MIN_OUTSTANDING_PO_KG).toLocaleString('id-ID', {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 2,
                                      })}{' '}
                                      · @33.000 Kg)
                                    </span>
                                  </div>
                                ) : (
                                  <div
                                    className="mt-1.5 pt-1 border-t border-amber-200/70 text-[10px] font-bold text-slate-600 font-sans"
                                    title={`Sisa ${remainingKg.toLocaleString('id-ID')} Kg kurang dari batas 1 rit (33.000 Kg / 33 Ton), sehingga tidak dimasukkan ke total Sisa Outstanding PO Dashboard`}
                                  >
                                    Tidak masuk Sisa Outstanding (&lt; 33 T)
                                  </div>
                                )}
                              </div>
                            ) : remainingKg < 0 ? (
                              <div
                                className={`inline-block text-right rounded-lg border px-3 py-2 ${
                                  toleranceBand === 'OVER_5'
                                    ? 'bg-rose-50/80 border-rose-200/80'
                                    : 'bg-emerald-50/80 border-emerald-200/80'
                                }`}
                              >
                                <div
                                  className={`text-[13.5px] font-black leading-tight ${
                                    toleranceBand === 'OVER_5' ? 'text-rose-800' : 'text-emerald-800'
                                  }`}
                                >
                                  Lebih +{Math.abs(remainingKg).toLocaleString('id-ID')} Kg
                                </div>
                                <div
                                  className={`text-[10.5px] font-semibold mt-0.5 ${
                                    toleranceBand === 'OVER_5' ? 'text-rose-700' : 'text-emerald-700'
                                  }`}
                                >
                                  (+{(Math.abs(remainingKg) / 1000).toLocaleString('id-ID', {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 2,
                                  })}{' '}
                                  Ton di atas PO)
                                </div>
                              </div>
                            ) : (
                              <div className="inline-block rounded-lg bg-emerald-50/80 border border-emerald-200/80 px-3 py-2 text-xs font-black text-emerald-800">
                                0 Kg (Pas 100%)
                              </div>
                            )}
                          </td>

                          {/* 5. REALISASI & SELISIH (%) */}
                          <td className="py-3.5 px-3.5 align-middle text-right font-mono-num whitespace-nowrap">
                            <div className="text-[15px] font-black text-slate-900 leading-tight">
                              {realizationPct.toFixed(2)}%
                            </div>
                            <span
                              className={`inline-block mt-1 px-2 py-0.5 rounded-md font-bold text-[10.5px] border ${
                                toleranceBand === 'OVER_5'
                                  ? 'bg-rose-50 text-rose-800 border-rose-200/90'
                                  : toleranceBand === 'WITHIN_5'
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200/90'
                                    : 'bg-amber-50 text-amber-900 border-amber-200/90'
                              }`}
                            >
                              {variancePct > 0 ? '+' : ''}
                              {variancePct.toFixed(2)}% vs PO
                            </span>
                          </td>

                          {/* 6. STATUS TOLERANSI (+/- 5%) */}
                          <td className="py-3.5 px-3.5 align-middle whitespace-nowrap">
                            {toleranceBand === 'OVER_5' ? (
                              <div className="rounded-lg bg-rose-50/75 border border-rose-200/80 px-3 py-2">
                                <div className="inline-flex items-center gap-1.5 text-[11px] font-black text-rose-800">
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-rose-600" />
                                  <span>Melebihi Toleransi (&gt; +{tolPct}%)</span>
                                </div>
                                <div className="text-[10.5px] font-mono-num font-semibold text-rose-700 mt-1">
                                  Over +{Math.round(excessOverMaxTolKg).toLocaleString('id-ID')} Kg (+
                                  {excessOverMaxTolPct.toFixed(2)}% di atas {100 + tolPct}%)
                                </div>
                              </div>
                            ) : toleranceBand === 'WITHIN_5' ? (
                              <div className="rounded-lg bg-emerald-50/75 border border-emerald-200/80 px-3 py-2">
                                <div className="inline-flex items-center gap-1.5 text-[11px] font-black text-emerald-800">
                                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                                  <span>Dalam Toleransi (±{tolPct}%)</span>
                                </div>
                                <div className="text-[10.5px] font-mono-num font-semibold text-emerald-700 mt-1">
                                  {varianceKg < 0
                                    ? `Kurang ${Math.abs(variancePct).toFixed(2)}% (masih ≤ ${tolPct}%) · PO Closed`
                                    : varianceKg > 0
                                      ? `Lebih +${variancePct.toFixed(2)}% (masih ≤ ${tolPct}%) · PO Closed`
                                      : 'Tepat 100% QTY PO'}
                                </div>
                              </div>
                            ) : (
                              <div className="rounded-lg bg-amber-50/70 border border-amber-200/80 px-3 py-2">
                                <div className="inline-flex items-center gap-1.5 text-[11px] font-black text-amber-900">
                                  <Clock className="w-3.5 h-3.5 shrink-0 text-amber-700" />
                                  <span>
                                    Kurang {Math.abs(variancePct).toFixed(2)}% (Belum Capai {100 - tolPct}%)
                                  </span>
                                </div>
                                <div className="text-[10.5px] font-mono-num font-semibold text-slate-700 mt-1">
                                  Butuh{' '}
                                  <span className="font-extrabold text-amber-900">
                                    {Math.round(needToMinTolKg).toLocaleString('id-ID')} Kg
                                  </span>{' '}
                                  lagi utk capai batas min. {100 - tolPct}% (-{tolPct}%)
                                </div>
                              </div>
                            )}
                          </td>

                          {/* 7. AKSI */}
                          <td className="py-3.5 px-3.5 align-middle text-right whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedPoToleranceId((prev) => (prev === po.id ? null : po.id))
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition-colors cursor-pointer bg-slate-50 hover:bg-slate-100 text-slate-800 border-slate-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                                title="Lihat rincian penerimaan aktual per Rit untuk PO ini"
                              >
                                <span>Detail ({receivedRitCount})</span>
                                {isExpanded ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => onNavigate('po')}
                                className="p-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-lg transition-colors font-bold cursor-pointer shadow-2xs"
                                title="Buka Halaman Purchase Order (PO)"
                              >
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>

                        {/* Rincian Penerimaan Aktual per Rit (Expandable Inline Drawer) */}
                        {isExpanded && (
                          <tr className="po-coffee-drawer">
                            <td colSpan={8} className="px-4 py-3.5 border-t border-[#d4b392]">
                              <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                                <div className="text-[11px] font-bold text-[#4a2b16] flex items-center gap-1.5">
                                  <History className="w-3.5 h-3.5 text-[#8c5227]" />
                                  <span>
                                    Rincian Penerimaan Netto Aktual — PO{' '}
                                    <span className="font-mono text-[#7c441c]">{po.poNumber}</span> (
                                    {po.supplierName})
                                  </span>
                                </div>
                                <div className="text-[10.5px] font-mono-num text-[#6b482c]">
                                  Batas Toleransi ±{tolPct}%:{' '}
                                  <strong className="text-[#3b2110]">
                                    {Math.round(minAllowedKg).toLocaleString('id-ID')} Kg
                                  </strong>{' '}
                                  s/d{' '}
                                  <strong className="text-[#3b2110]">
                                    {Math.round(maxAllowedKg).toLocaleString('id-ID')} Kg
                                  </strong>
                                </div>
                              </div>

                              {receipts.length === 0 ? (
                                <div className="text-[11px] text-[#6b482c] bg-[#fffcf8] border border-[#d6b696] rounded-lg p-3 text-center">
                                  Belum ada armada yang selesai Timbang Keluar (Netto Aktual) untuk PO ini.
                                </div>
                              ) : (
                                <div className="overflow-x-auto rounded-lg border border-[#d4b392] bg-[#fffcf8]">
                                  <table className="po-coffee-subtable w-full text-left text-[11px] border-collapse">
                                    <thead className="font-bold uppercase text-[10px]">
                                      <tr>
                                        <th className="py-2 px-2.5 whitespace-nowrap">Tgl Kedatangan</th>
                                        <th className="py-2 px-2.5 whitespace-nowrap">Rit Ke-</th>
                                        <th className="py-2 px-2.5 whitespace-nowrap">Nopol &amp; Tiket</th>
                                        <th className="py-2 px-2.5 whitespace-nowrap">Driver &amp; SJ</th>
                                        <th className="py-2 px-2.5 text-right whitespace-nowrap">Netto Aktual</th>
                                        <th className="py-2 px-2.5 text-right whitespace-nowrap">Akumulasi Netto</th>
                                        <th className="py-2 px-2.5 text-right whitespace-nowrap">Sisa PO Setelah Rit</th>
                                        <th className="py-2 px-2.5 text-right whitespace-nowrap">Aksi</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                      {receipts.map((rec) => {
                                        const recDate = rec.tx.gateInTime
                                          ? new Date(rec.tx.gateInTime).toLocaleDateString('id-ID', {
                                              day: '2-digit',
                                              month: '2-digit',
                                              year: 'numeric',
                                            })
                                          : '-';
                                        const recTime = rec.tx.gateInTime
                                          ? `${new Date(rec.tx.gateInTime).toLocaleTimeString('id-ID', {
                                              hour: '2-digit',
                                              minute: '2-digit',
                                            })} WIB`
                                          : '-';
                                        return (
                                          <tr key={rec.tx.id} className="hover:bg-slate-50">
                                            <td className="py-2 px-2.5 font-mono-num whitespace-nowrap">
                                              <span className="font-bold text-slate-800">{recDate}</span>{' '}
                                              <span className="text-[10px] text-amber-700">{recTime}</span>
                                            </td>
                                            <td className="py-2 px-2.5 whitespace-nowrap">
                                              <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-200 font-mono-num font-bold text-[10px]">
                                                {rec.ritInfo.ritCategory}
                                              </span>
                                            </td>
                                            <td className="py-2 px-2.5 font-mono-num whitespace-nowrap">
                                              <span className="font-bold text-slate-900">{rec.tx.vehiclePlate}</span>
                                              <span className="text-[10px] text-slate-500 ml-1.5">
                                                {formatDisplayTicketNumber(rec.tx.ticketNumber)}
                                              </span>
                                            </td>
                                            <td className="py-2 px-2.5 whitespace-nowrap">
                                              <span className="font-semibold text-slate-800">{rec.tx.driverName}</span>
                                              <span className="text-[10px] text-slate-500 ml-1.5 font-mono">
                                                SJ: {rec.tx.suratJalanNumber || '-'}
                                              </span>
                                            </td>
                                            <td className="py-2 px-2.5 text-right font-mono-num font-bold text-emerald-700 whitespace-nowrap">
                                              {rec.nettoKg.toLocaleString('id-ID')} Kg
                                            </td>
                                            <td className="py-2 px-2.5 text-right font-mono-num font-semibold text-slate-800 whitespace-nowrap">
                                              {rec.cumulativeNettoKg.toLocaleString('id-ID')} Kg
                                            </td>
                                            <td className="py-2 px-2.5 text-right font-mono-num whitespace-nowrap">
                                              {rec.remainingAfterKg >= 0 ? (
                                                <span className="font-bold text-amber-800">
                                                  Sisa {rec.remainingAfterKg.toLocaleString('id-ID')} Kg (
                                                  {rec.remainingAfterPct.toFixed(1)}%)
                                                </span>
                                              ) : (
                                                <span className="font-bold text-rose-700">
                                                  Lebih +{Math.abs(rec.remainingAfterKg).toLocaleString('id-ID')} Kg (+
                                                  {Math.abs(rec.remainingAfterPct).toFixed(1)}%)
                                                </span>
                                              )}
                                            </td>
                                            <td className="py-2 px-2.5 text-right whitespace-nowrap">
                                              <div className="inline-flex items-center gap-1">
                                                <button
                                                  type="button"
                                                  onClick={() => setSelectedTimelineTx(rec.tx)}
                                                  className="p-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded border border-slate-300 cursor-pointer"
                                                  title="Lihat Timeline Durasi"
                                                >
                                                  <History className="w-3 h-3 text-amber-700" />
                                                </button>
                                                {onOpenTicket && (
                                                  <button
                                                    type="button"
                                                    onClick={() => onOpenTicket(rec.tx)}
                                                    className="p-1 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded cursor-pointer"
                                                    title="Cetak Berita Acara In Out"
                                                  >
                                                    <Printer className="w-3 h-3" />
                                                  </button>
                                                )}
                                              </div>
                                            </td>
                                          </tr>
                                        );
                                      })}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Pagination Kontrol (Maksimal 5 Data PO Terbaru per Halaman) */}
        {filteredPoToleranceList.length > 0 && (
          <div className="po-coffee-footer flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3 text-xs">
            <div className="text-[#5c3b22] font-mono-num">
              Menampilkan{' '}
              <span className="font-bold text-[#3b2110]">
                {toleranceStartIndex + 1}–{toleranceEndIndex}
              </span>{' '}
              dari{' '}
              <span className="font-bold text-[#3b2110]">
                {filteredPoToleranceList.length}
              </span>{' '}
              PO · Halaman{' '}
              <span className="font-bold text-[#7c441c]">{safeTolerancePage}</span> /{' '}
              <span className="font-bold text-[#3b2110]">{toleranceTotalPages}</span>{' '}
              <span className="text-[11px] text-[#755033]">
                (Maks. {TOLERANCE_PAGE_SIZE} data terbaru/halaman)
              </span>
            </div>

            {toleranceTotalPages > 1 && (
              <div className="flex items-center flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setTolerancePage((p) => Math.max(1, p - 1))}
                  disabled={safeTolerancePage <= 1}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#caa47e] bg-[#fffcf8] text-[#4a2b16] font-semibold hover:bg-[#f6e8d8] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Sebelumnya</span>
                </button>

                {Array.from({ length: toleranceTotalPages }, (_, idx) => idx + 1)
                  .filter(
                    (page) =>
                      page === 1 ||
                      page === toleranceTotalPages ||
                      Math.abs(page - safeTolerancePage) <= 1
                  )
                  .reduce<(number | 'ellipsis')[]>((acc, page, idx, arr) => {
                    if (idx > 0 && page - arr[idx - 1] > 1) {
                      acc.push('ellipsis');
                    }
                    acc.push(page);
                    return acc;
                  }, [])
                  .map((entry, idx) =>
                    entry === 'ellipsis' ? (
                      <span
                        key={`tol-ellipsis-${idx}`}
                        className="px-1.5 text-[#8c6546] font-mono-num select-none"
                      >
                        ...
                      </span>
                    ) : (
                      <button
                        key={`tol-page-${entry}`}
                        type="button"
                        onClick={() => setTolerancePage(entry)}
                        className={`min-w-[30px] px-2 py-1.5 rounded-lg border font-mono-num font-bold transition-colors cursor-pointer ${
                          entry === safeTolerancePage
                            ? 'bg-[#7c4821] border-[#6b3c19] shadow-2xs'
                            : 'bg-[#fffcf8] text-[#4a2b16] border-[#caa47e] hover:bg-[#f6e8d8]'
                        }`}
                      >
                        <span className={entry === safeTolerancePage ? 'text-white!' : ''}>
                          {entry}
                        </span>
                      </button>
                    )
                  )}

                <button
                  type="button"
                  onClick={() => setTolerancePage((p) => Math.min(toleranceTotalPages, p + 1))}
                  disabled={safeTolerancePage >= toleranceTotalPages}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#caa47e] bg-[#fffcf8] text-[#4a2b16] font-semibold hover:bg-[#f6e8d8] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <span>Berikutnya</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* SECTION: HISTORICAL DATA PENERIMAAN BATUBARA (MINGGUAN, BULANAN, TAHUNAN) */}
      {/* ========================================================================= */}
      <CoalReceivingHistoricalSection
        transactions={transactions}
        purchaseOrders={purchaseOrders}
        schedules={schedules}
        onNavigate={onNavigate}
      />

      {/* ========================================================================= */}
      {/* SECTION: GRAFIK PERFORMA SUPPLIER BATUBARA                                */}
      {/* ========================================================================= */}
      <SupplierPerformanceChart
        transactions={transactions}
        purchaseOrders={purchaseOrders}
        schedules={schedules}
        selectedSupplierFilter={cycleVendorFilter}
        onSupplierFilterChange={setCycleVendorFilter}
        onCreateBackdateTransaction={onCreateBackdateTransaction}
        defaultOperatorName={defaultOperatorName}
      />

      {/* ========================================================================= */}
      {/* SECTION: RIWAYAT SISTEM INTEGRASI & BREAKDOWN WAKTU PROSES PER SUB-PROSES */}
      {/* ========================================================================= */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-sm space-y-5">
        {/* Benchmark / Rata-Rata Durasi Tiap Sub-Proses (Tanpa QC-PA) */}
        <div className="bg-slate-950/70 border border-slate-800/90 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <span className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" />
              Rata-Rata Waktu Siklus Operasional (Gate In s.d. Gate Out · Diluar QC-PA)
            </span>
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 font-mono-num">
              {registeredCycleVendors.length > 0 && (
                <div className="flex items-center gap-1.5 font-sans">
                  <div className="relative flex items-center">
                    <Building2 className="w-3.5 h-3.5 text-amber-600 absolute left-2.5 pointer-events-none" />
                    <select
                      aria-label="Pilih Vendor Terdaftar untuk Rata-Rata Waktu Bongkar"
                      value={cycleVendorFilter}
                      onChange={(e) => setCycleVendorFilter(e.target.value)}
                      className="appearance-none bg-white border border-slate-300 hover:border-amber-500 focus:border-amber-500 focus:outline-none rounded-lg pl-8 pr-7 py-1 text-[11px] font-semibold text-slate-800 shadow-2xs cursor-pointer max-w-[260px]"
                    >
                      <option value="ALL">
                        Semua Vendor ({completedToday.length} Armada)
                      </option>
                      {registeredCycleVendors.map((vendor) => (
                        <option key={vendor.key} value={vendor.key}>
                          {vendor.name} ({vendor.count} Armada)
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-500 absolute right-2 pointer-events-none" />
                  </div>
                  {cycleVendorFilter !== 'ALL' && (
                    <button
                      type="button"
                      onClick={() => setCycleVendorFilter('ALL')}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 transition-colors cursor-pointer"
                      title="Reset filter vendor ke semua vendor"
                    >
                      <X className="w-3 h-3" />
                      <span>Reset</span>
                    </button>
                  )}
                </div>
              )}
              {subProcessAverages.minTotalMinutes !== null && subProcessAverages.maxTotalMinutes !== null && (
                <span className="px-2 py-0.5 rounded bg-white border border-slate-300 text-slate-700">
                  Rentang: <strong className="text-slate-900">{formatMinutesBadge(subProcessAverages.minTotalMinutes)}</strong> – <strong className="text-amber-800">{formatMinutesBadge(subProcessAverages.maxTotalMinutes)}</strong>
                </span>
              )}
              <span>
                Sampel: <strong className="text-slate-900">{subProcessAverages.count}</strong> armada selesai checkout
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5 text-xs font-mono-num">
            {/* Total Siklus (Solid Enterprise KPI Panel) */}
            <div className="p-3.5 bg-gradient-to-b from-amber-50 via-amber-100/90 to-amber-200/75 border border-amber-400 border-b-[4px] border-b-amber-500 rounded-xl shadow-[0_10px_22px_-6px_rgba(217,119,6,0.24),0_4px_8px_-2px_rgba(217,119,6,0.12),inset_0_1px_0_rgba(255,255,255,0.9)] hover:-translate-y-0.5 hover:shadow-[0_14px_26px_-6px_rgba(217,119,6,0.3),0_6px_10px_-3px_rgba(217,119,6,0.16),inset_0_1px_0_rgba(255,255,255,1)] transition-all duration-200">
              <span className="text-[10px] text-amber-950 font-sans block uppercase font-bold">Total Waktu Siklus</span>
              <div className="text-lg font-black text-amber-900 mt-0.5">
                {formatMinutesBadge(subProcessAverages.avgTotalCycleMinutes)}
              </div>
              <span className="text-[10px] text-amber-900/90 font-sans block truncate" title={selectedCycleVendorLabel || 'Semua Vendor'}>
                {subProcessAverages.avgTotalCycleMinutes !== null
                  ? `Rata-rata ${subProcessAverages.avgTotalCycleMinutes} Menit${selectedCycleVendorLabel ? ` · ${selectedCycleVendorLabel}` : ''}`
                  : selectedCycleVendorLabel
                    ? `Belum ada sampel (${selectedCycleVendorLabel})`
                    : 'Rata-rata siklus'}
              </span>
            </div>

            {/* Sub-Proses 1: Pos Security -> Timbang Masuk */}
            <div className="p-3.5 bg-gradient-to-b from-white via-white to-slate-50/90 border border-slate-300/90 border-b-[4px] border-b-slate-300 rounded-xl shadow-[0_10px_22px_-6px_rgba(15,23,42,0.16),0_4px_8px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.95)] hover:-translate-y-0.5 hover:shadow-[0_14px_26px_-6px_rgba(15,23,42,0.2),0_6px_10px_-3px_rgba(15,23,42,0.1),inset_0_1px_0_rgba(255,255,255,1)] transition-all duration-200">
              <span className="text-[10px] text-slate-600 font-sans block uppercase font-semibold">1. Antre Timbang In</span>
              <div className="text-base font-bold text-slate-900 mt-0.5">
                {formatMinutesBadge(subProcessAverages.avgGateInToWeighIn)}
              </div>
              <span className="text-[10px] text-slate-500 font-sans">Gate In ➔ Timbang In</span>
            </div>

            {/* Sub-Proses 2: Timbang Masuk -> Bongkar Stockpile */}
            <div className="p-3.5 bg-gradient-to-b from-white via-white to-slate-50/90 border border-slate-300/90 border-b-[4px] border-b-slate-300 rounded-xl shadow-[0_10px_22px_-6px_rgba(15,23,42,0.16),0_4px_8px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.95)] hover:-translate-y-0.5 hover:shadow-[0_14px_26px_-6px_rgba(15,23,42,0.2),0_6px_10px_-3px_rgba(15,23,42,0.1),inset_0_1px_0_rgba(255,255,255,1)] transition-all duration-200">
              <span className="text-[10px] text-slate-600 font-sans block uppercase font-semibold">2. Dumping Stockpile</span>
              <div className="text-base font-bold text-sky-800 mt-0.5">
                {formatMinutesBadge(subProcessAverages.avgWeighInToUnloading)}
              </div>
              <span className="text-[10px] text-slate-500 font-sans">Timbang In ➔ Bongkar</span>
            </div>

            {/* Sub-Proses 3: Bongkar -> Timbang Keluar */}
            <div className="p-3.5 bg-gradient-to-b from-white via-white to-slate-50/90 border border-slate-300/90 border-b-[4px] border-b-slate-300 rounded-xl shadow-[0_10px_22px_-6px_rgba(15,23,42,0.16),0_4px_8px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.95)] hover:-translate-y-0.5 hover:shadow-[0_14px_26px_-6px_rgba(15,23,42,0.2),0_6px_10px_-3px_rgba(15,23,42,0.1),inset_0_1px_0_rgba(255,255,255,1)] transition-all duration-200">
              <span className="text-[10px] text-slate-600 font-sans block uppercase font-semibold">3. Timbang Keluar (Tare)</span>
              <div className="text-base font-bold text-emerald-800 mt-0.5">
                {formatMinutesBadge(subProcessAverages.avgUnloadingToWeighOut)}
              </div>
              <span className="text-[10px] text-slate-500 font-sans">Bongkar ➔ Timbang Out</span>
            </div>

            {/* Sub-Proses 4: Timbang Keluar -> Gate Out */}
            <div className="p-3.5 bg-gradient-to-b from-white via-white to-slate-50/90 border border-slate-300/90 border-b-[4px] border-b-slate-300 rounded-xl shadow-[0_10px_22px_-6px_rgba(15,23,42,0.16),0_4px_8px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.95)] hover:-translate-y-0.5 hover:shadow-[0_14px_26px_-6px_rgba(15,23,42,0.2),0_6px_10px_-3px_rgba(15,23,42,0.1),inset_0_1px_0_rgba(255,255,255,1)] transition-all duration-200">
              <span className="text-[10px] text-slate-600 font-sans block uppercase font-semibold">4. Checkout Gerbang</span>
              <div className="text-base font-bold text-rose-800 mt-0.5">
                {formatMinutesBadge(subProcessAverages.avgWeighOutToGateOut)}
              </div>
              <span className="text-[10px] text-slate-500 font-sans">Timbang Out ➔ Gate Out</span>
            </div>
          </div>

          <CycleDurationParetoChart
            transactions={filteredCycleCompleted}
            allTransactions={transactions}
            schedules={schedules}
            selectedVendorLabel={selectedCycleVendorLabel}
            isOpen={isCycleParetoOpen}
            onToggleOpen={() => setIsCycleParetoOpen((prev) => !prev)}
            onSelectTransaction={(tx) => setSelectedTimelineTx(tx)}
          />

          {subProcessAverages.anomalousCount > 0 && (
            <div className="rounded-lg bg-amber-50 border border-amber-300 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[11px] text-amber-950">
                <span className="flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  <span>
                    Terdeteksi <strong className="font-mono-num">{subProcessAverages.anomalousCount}</strong> armada dengan urutan jam antar-tahap terbalik (misal jam Bongkar lebih awal dari Timbang In). Tahap tersebut dikecualikan dari rata-rata sub-proses agar tidak melonjak +24 jam.
                  </span>
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setIsAnomalyListExpanded((prev) => !prev)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white hover:bg-amber-100 border border-amber-300 text-amber-950 font-bold transition-colors cursor-pointer"
                  >
                    <span>
                      {isAnomalyListExpanded
                        ? 'Sembunyikan Detail'
                        : `Lihat Detail (${subProcessAverages.anomalousCount} Armada)`}
                    </span>
                    {isAnomalyListExpanded ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('transactions')}
                    className="text-amber-900 hover:text-amber-950 font-bold underline cursor-pointer"
                  >
                    Buka Data Transaksi
                  </button>
                </div>
              </div>

              {isAnomalyListExpanded && (
                <div className="border-t border-amber-200 bg-white overflow-x-auto">
                  <table className="w-full text-left text-[11px] border-collapse">
                    <thead className="bg-amber-50/70 text-slate-700 border-b border-amber-200 uppercase text-[10px]">
                      <tr>
                        <th className="py-2 px-3 whitespace-nowrap">Nopol, Tiket & RIT</th>
                        <th className="py-2 px-3 whitespace-nowrap">Driver & Supplier</th>
                        <th className="py-2 px-3 whitespace-nowrap">Urutan 5 Jam Tahapan</th>
                        <th className="py-2 px-3 whitespace-nowrap">Jam Terbalik (Perlu Revisi)</th>
                        <th className="py-2 px-3 text-right whitespace-nowrap">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {subProcessAverages.anomalousTransactions.map((item) => (
                        <tr key={item.tx.id} className="hover:bg-amber-50/40">
                          <td className="py-2 px-3 whitespace-nowrap align-top">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono-num font-bold text-amber-950 bg-amber-100 border border-amber-300 px-1.5 py-0.5 rounded">
                                {item.tx.vehiclePlate}
                              </span>
                              <span className="font-mono-num text-[10px] font-bold text-rose-800 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded">
                                {item.ritCategory}
                              </span>
                            </div>
                            <div className="font-mono-num text-[10px] text-slate-500 mt-0.5">
                              {formatDisplayTicketNumber(item.tx.ticketNumber)}
                            </div>
                          </td>
                          <td className="py-2 px-3 align-top">
                            <div className="font-semibold text-slate-900">{item.tx.driverName || '-'}</div>
                            <div className="text-[10px] text-slate-600 truncate max-w-[190px]" title={item.tx.supplierName}>
                              {item.tx.poNumber} · {item.tx.supplierName}
                            </div>
                          </td>
                          <td className="py-2 px-3 align-top">
                            <div className="flex flex-wrap gap-1 font-mono-num text-[10px]">
                              {item.stageTimes.map((st, sIdx) => (
                                <span
                                  key={sIdx}
                                  className={`px-1.5 py-0.5 rounded border ${
                                    st.isInverted
                                      ? 'bg-rose-100 border-rose-400 text-rose-900 font-bold'
                                      : 'bg-slate-50 border-slate-200 text-slate-700'
                                  }`}
                                >
                                  <span className="font-sans text-[9px] text-slate-500 mr-1">{st.label}:</span>
                                  {st.display}
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="py-2 px-3 align-top">
                            <div className="space-y-0.5">
                              {item.issues.map((issue, iIdx) => (
                                <div
                                  key={iIdx}
                                  className="font-mono-num text-[10px] font-bold text-rose-800 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded inline-block"
                                >
                                  {issue}
                                </div>
                              ))}
                            </div>
                          </td>
                          <td className="py-2 px-3 text-right whitespace-nowrap align-top">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setSelectedTimelineTx(item.tx)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 text-[10px] font-semibold transition-colors cursor-pointer"
                                title="Lihat Timeline Lengkap"
                              >
                                <History className="w-3 h-3" />
                                <span>Timeline</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onNavigate('transactions', item.tx.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-500 hover:bg-amber-600 text-slate-950 text-[10px] font-bold transition-colors shadow-2xs cursor-pointer"
                                title="Buka langsung form edit jam di Data Transaksi"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>Edit Jam</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Subheader Durasi Waktu Riwayat Bongkar langsung di atas daftar kartu armada */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1 border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2">
            <Warehouse className="w-5 h-5 text-amber-600" />
            <h3 className="text-base font-bold text-slate-900 tracking-wide">
              Durasi Waktu Riwayat Bongkar
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Dropdown Filter Nama Supplier Terdaftar */}
            <div className="relative flex items-center">
              <Building2 className="w-3.5 h-3.5 text-amber-600 absolute left-2.5 pointer-events-none" />
              <select
                aria-label="Filter Nama Supplier Terdaftar"
                value={historySupplierFilter}
                onChange={(e) => setHistorySupplierFilter(e.target.value)}
                className="appearance-none bg-white border border-slate-300 hover:border-amber-500 focus:border-amber-500 focus:outline-none rounded-lg pl-8 pr-8 py-1.5 text-xs font-semibold text-slate-800 shadow-xs cursor-pointer transition-colors min-w-[220px] max-w-[300px]"
              >
                <option value="">
                  Semua Supplier ({baseFilteredHistoryTrucks.length} Armada)
                </option>
                {registeredHistorySuppliers.map((sup) => (
                  <option key={sup.name} value={sup.name}>
                    {sup.name} ({sup.count} Armada)
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-slate-500 absolute right-2.5 pointer-events-none" />
            </div>

            {historySupplierFilter && (
              <button
                type="button"
                onClick={() => setHistorySupplierFilter('')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 transition-colors cursor-pointer"
                title="Reset filter supplier"
              >
                <X className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        {/* List of Vehicles with Expandable Sub-Process Breakdown (5 data per halaman + Pagination) */}
        {transactions.length === 0 ? (
          <div className="text-center py-10 bg-slate-950/40 border border-dashed border-slate-800 rounded-xl text-slate-500">
            <Clock className="w-10 h-10 mx-auto mb-2 text-slate-600" />
            <p className="text-sm font-semibold text-slate-300">Belum ada riwayat transaksi armada pada sistem.</p>
            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
              Saat armada baru dicatat di Pos Security (Gate In & Gate Out) dan melewati stasiun timbang, data waktu proses dan breakdown tiap tahapan akan otomatis tercatat dan tersaji di sini secara real-time.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('security')}
              className="mt-4 px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs rounded-lg transition-colors shadow-sm cursor-pointer"
            >
              Mulai Input Armada di Pos Security
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="overflow-x-auto rounded-xl border border-slate-300 bg-white shadow-xs">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-100 text-slate-700 border-b-2 border-slate-300 font-bold uppercase text-[11px] tracking-wide">
                  <tr>
                    <th className="py-3 px-3 whitespace-nowrap">Nopol</th>
                    <th className="py-3 px-3 whitespace-nowrap">Tgl Kedatangan</th>
                    <th className="py-3 px-3 whitespace-nowrap">RIT</th>
                    <th className="py-3 px-3 whitespace-nowrap">Status</th>
                    <th className="py-3 px-3 whitespace-nowrap">Nama Driver</th>
                    <th className="py-3 px-3 whitespace-nowrap">PO / Supplier</th>
                    <th className="py-3 px-3 whitespace-nowrap">Timeline</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">Aksi</th>
                  </tr>
                  {/* Baris Pencarian Per Kolom Header */}
                  <tr className="bg-slate-50 border-t border-slate-200 font-normal normal-case tracking-normal">
                    {/* 1. Nopol */}
                    <th className="px-2 py-2">
                      <div className="relative flex items-center">
                        <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                        <input
                          type="text"
                          value={histColPlate}
                          onChange={(e) => setHistColPlate(e.target.value)}
                          placeholder="Cari Nopol..."
                          className="w-full min-w-[105px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                        />
                        {histColPlate && (
                          <button
                            type="button"
                            onClick={() => setHistColPlate('')}
                            className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                            title="Hapus filter nopol"
                          >
                            ×
                          </button>
                        )}
                      </div>
                    </th>

                    {/* 2. Tgl Kedatangan */}
                    <th className="px-2 py-2">
                      <div className="relative flex items-center">
                        <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                        <input
                          type="text"
                          value={histColDate}
                          onChange={(e) => setHistColDate(e.target.value)}
                          placeholder="Cari Tanggal..."
                          className="w-full min-w-[105px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                        />
                        {histColDate && (
                          <button
                            type="button"
                            onClick={() => setHistColDate('')}
                            className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                            title="Hapus filter tanggal"
                          >
                            ×
                          </button>
                        )}
                      </div>
                    </th>

                    {/* 3. RIT */}
                    <th className="px-2 py-2">
                      <div className="relative flex items-center">
                        <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                        <input
                          type="text"
                          value={histColRit}
                          onChange={(e) => setHistColRit(e.target.value)}
                          placeholder="Cari RIT..."
                          className="w-full min-w-[90px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                        />
                        {histColRit && (
                          <button
                            type="button"
                            onClick={() => setHistColRit('')}
                            className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                            title="Hapus filter RIT"
                          >
                            ×
                          </button>
                        )}
                      </div>
                    </th>

                    {/* 4. Status */}
                    <th className="px-2 py-2">
                      <select
                        value={histColStatus}
                        onChange={(e) => setHistColStatus(e.target.value)}
                        className="w-full min-w-[130px] px-2 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs cursor-pointer"
                      >
                        <option value="">Semua Status</option>
                        <option value="COMPLETED">Selesai (Keluar)</option>
                        <option value="GATE_IN">Gate In</option>
                        <option value="TIMBANG_MASUK">Timbang Masuk</option>
                        <option value="BONGKAR">Proses Bongkar</option>
                        <option value="TIMBANG_KELUAR">Timbang Keluar</option>
                        <option value="GATE_OUT">Menunggu Gate Out</option>
                        <option value="REJECTED">Ditolak / Retur</option>
                      </select>
                    </th>

                    {/* 5. Nama Driver */}
                    <th className="px-2 py-2">
                      <div className="relative flex items-center">
                        <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                        <input
                          type="text"
                          value={histColDriver}
                          onChange={(e) => setHistColDriver(e.target.value)}
                          placeholder="Cari Driver..."
                          className="w-full min-w-[110px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                        />
                        {histColDriver && (
                          <button
                            type="button"
                            onClick={() => setHistColDriver('')}
                            className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                            title="Hapus filter driver"
                          >
                            ×
                          </button>
                        )}
                      </div>
                    </th>

                    {/* 6. PO / Supplier */}
                    <th className="px-2 py-2">
                      <div className="relative flex items-center">
                        <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                        <input
                          type="text"
                          value={histColPoSupplier}
                          onChange={(e) => setHistColPoSupplier(e.target.value)}
                          placeholder="Cari PO / Supplier..."
                          className="w-full min-w-[140px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                        />
                        {histColPoSupplier && (
                          <button
                            type="button"
                            onClick={() => setHistColPoSupplier('')}
                            className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                            title="Hapus filter PO / Supplier"
                          >
                            ×
                          </button>
                        )}
                      </div>
                    </th>

                    {/* 7. Timeline */}
                    <th className="px-2 py-2">
                      <div className="relative flex items-center">
                        <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                        <input
                          type="text"
                          value={histColTimeline}
                          onChange={(e) => setHistColTimeline(e.target.value)}
                          placeholder="Cari Durasi..."
                          className="w-full min-w-[105px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                        />
                        {histColTimeline && (
                          <button
                            type="button"
                            onClick={() => setHistColTimeline('')}
                            className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                            title="Hapus filter durasi"
                          >
                            ×
                          </button>
                        )}
                      </div>
                    </th>

                    {/* 8. Aksi / Reset Filter */}
                    <th className="px-2 py-2 text-right">
                      {isAnyHistoryColFilterActive ? (
                        <button
                          type="button"
                          onClick={handleResetHistoryColFilters}
                          className="inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-300 rounded shadow-2xs transition-colors cursor-pointer whitespace-nowrap"
                          title="Reset semua filter pencarian kolom"
                        >
                          <X className="w-3 h-3" />
                          <span>Reset</span>
                        </button>
                      ) : (
                        <span className="text-[10px] text-slate-400 font-medium">Filter</span>
                      )}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredHistoryTrucks.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 px-4 text-center bg-slate-50/50">
                        <Clock className="w-8 h-8 mx-auto mb-2 text-slate-400" />
                        <p className="text-sm font-semibold text-slate-700">
                          Tidak ada data riwayat bongkar yang sesuai dengan filter pencarian.
                        </p>
                        <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                          {historySupplierFilter
                            ? `Belum ada transaksi bongkar untuk supplier "${historySupplierFilter}" pada filter saat ini.`
                            : 'Coba ubah kata kunci pencarian pada kolom di atas atau reset semua filter.'}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setHistorySupplierFilter('');
                            setHistoryFilter('ALL');
                            handleResetHistoryColFilters();
                          }}
                          className="mt-3 px-4 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs rounded-lg transition-colors shadow-xs cursor-pointer"
                        >
                          Reset Semua Filter
                        </button>
                      </td>
                    </tr>
                  ) : (
                  paginatedHistoryTrucks.map((tx) => {
                    const { checkpoints, totalDuration } = getOperationalTimeline(tx);
                    const ritInfo = resolveTransactionRitInfo(tx, transactions, schedules);
                    const isExpanded = expandedTxId === tx.id;
                    const isCompleted = tx.status === 'COMPLETED';
                    const formattedArrivalDate = tx.gateInTime
                      ? new Date(tx.gateInTime).toLocaleDateString('id-ID', {
                          day: '2-digit',
                          month: '2-digit',
                          year: 'numeric',
                        })
                      : '-';

                    return (
                      <React.Fragment key={tx.id}>
                        <tr
                          className={`transition-colors ${
                            isExpanded
                              ? 'bg-amber-50/40'
                              : isCompleted
                                ? 'bg-white hover:bg-slate-50'
                                : 'bg-amber-50/20 hover:bg-amber-50/50'
                          }`}
                        >
                          {/* 1. NOPOL */}
                          <td className="py-3 px-3 align-middle whitespace-nowrap">
                            <span className="inline-block font-mono text-sm font-black text-amber-900 bg-amber-100 px-2.5 py-1 rounded-lg border border-amber-300 tracking-wider">
                              {tx.vehiclePlate}
                            </span>
                          </td>

                          {/* 2. TGL KEDATANGAN */}
                          <td className="py-3 px-3 align-middle whitespace-nowrap">
                            <span className="inline-flex items-center gap-1 bg-slate-100 text-slate-900 px-2.5 py-1 rounded border border-slate-300 font-mono-num font-bold text-xs">
                              {formattedArrivalDate}
                            </span>
                          </td>

                          {/* 3. RIT */}
                          <td className="py-3 px-3 align-middle whitespace-nowrap">
                            <span className="inline-block text-xs font-mono font-bold px-2.5 py-1 rounded-lg bg-sky-50 text-sky-800 border border-sky-300">
                              {ritInfo.ritCategory}
                            </span>
                          </td>

                          {/* 4. STATUS */}
                          <td className="py-3 px-3 align-middle whitespace-nowrap">
                            <span
                              className={`inline-block px-2.5 py-1 rounded text-[11px] font-bold ${
                                isCompleted
                                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                  : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                              }`}
                            >
                              {isCompleted ? 'SELESAI (SUDAH KELUAR GERBANG)' : `SEDANG PROSES (${tx.status})`}
                            </span>
                          </td>

                          {/* 5. NAMA DRIVER */}
                          <td className="py-3 px-3 align-middle whitespace-nowrap">
                            <span className="text-xs font-bold text-slate-900">
                              {tx.driverName || '-'}
                            </span>
                          </td>

                          {/* 6. PO / SUPPLIER */}
                          <td className="py-3 px-3 align-middle">
                            <div className="font-mono text-xs font-bold text-amber-800 whitespace-nowrap">
                              {tx.poNumber}
                            </div>
                            <div className="text-[11px] text-slate-600 font-medium leading-snug max-w-[240px] truncate" title={tx.supplierName}>
                              {tx.supplierName}
                            </div>
                          </td>

                          {/* 7. TIMELINE */}
                          <td className="py-3 px-3 align-middle whitespace-nowrap font-mono-num">
                            <div className="text-[10px] text-slate-500 font-sans font-medium leading-tight">
                              Total Durasi Operasional
                            </div>
                            <div className="text-xs font-black text-amber-900 flex items-center gap-1.5 mt-0.5">
                              <Clock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                              <span>{totalDuration.text}</span>
                            </div>
                          </td>

                          {/* 8. AKSI */}
                          <td className="py-3 px-3 align-middle text-right whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => toggleExpand(tx.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-lg border border-slate-700 transition-colors cursor-pointer whitespace-nowrap"
                              >
                                <span>{isExpanded ? 'Tutup Rincian' : 'Rincian Breakdown'}</span>
                                {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                              </button>

                              <button
                                type="button"
                                onClick={() => setSelectedTimelineTx(tx)}
                                className="p-1.5 bg-slate-800 hover:bg-slate-700 text-amber-400 rounded-lg border border-slate-700 transition-colors cursor-pointer"
                                title="Buka Timeline Grafis Lengkap"
                              >
                                <History className="w-4 h-4" />
                              </button>

                              {onOpenTicket && isCompleted && (
                                <button
                                  type="button"
                                  onClick={() => onOpenTicket(tx)}
                                  className="p-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-lg transition-colors font-bold cursor-pointer"
                                  title="Cetak Dokumen Berita Acara In Out"
                                >
                                  <Printer className="w-4 h-4" />
                                </button>
                              )}

                              {onDeleteTransaction && (
                                <button
                                  type="button"
                                  onClick={() => setDeletingTx(tx)}
                                  className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-300 rounded-lg transition-colors font-bold cursor-pointer"
                                  title="Hapus Riwayat Bongkar"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>

                        {/* Expandable Sub-Process Breakdown View */}
                        {isExpanded && (
                          <tr className="bg-slate-50/90">
                            <td colSpan={8} className="p-4 border-t border-slate-200">
                              <div className="space-y-3">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs text-slate-600">
                                  <span className="font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1">
                                    <Activity className="w-3.5 h-3.5 text-amber-600" />
                                    Rincian Durasi Per Masing-Masing Sub-Proses:
                                  </span>
                                  <span className="font-mono-num text-slate-700">
                                    Tgl Kedatangan: <strong className="text-slate-950 font-bold">{formattedArrivalDate}</strong> · Masuk: <strong className="text-slate-950">{checkpoints[0]?.formattedTime} WIB</strong> ➔ Keluar: <strong className="text-slate-950">{checkpoints[checkpoints.length - 1]?.formattedTime !== '-' ? checkpoints[checkpoints.length - 1]?.formattedTime + ' WIB' : 'Masih di dalam'}</strong>
                                  </span>
                                </div>

                                {/* 5-Stage Operational Sub-Process Breakdown Grid (Diluar QC-PA) */}
                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
                                  {/* Sub-Proses 1: Gate In */}
                                  <div className="p-3 rounded-lg bg-white border border-slate-300 space-y-1 shadow-xs flex flex-col justify-between">
                                    <div className="space-y-1">
                                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-900">
                                        <span className="flex items-center gap-1">
                                          <ShieldCheck className="w-3.5 h-3.5 text-amber-600" />
                                          1. Gate In Posko
                                        </span>
                                        <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">Done</span>
                                      </div>
                                      <div className="text-[10px] font-mono-num text-slate-700">
                                        Tgl: <strong className="text-slate-950 font-bold">{checkpoints[0]?.formattedDate || formattedArrivalDate}</strong>
                                      </div>
                                      <div className="text-[11px] font-mono-num text-slate-700">
                                        Waktu: <strong className="text-slate-950 font-bold">{checkpoints[0]?.formattedTime} WIB</strong>
                                      </div>
                                      <div className="text-[10px] text-slate-600 truncate">
                                        Petugas: {tx.securityOfficer || 'Security Posko'}
                                      </div>
                                      <div className="text-[10px] text-slate-600 truncate">
                                        SJ: {tx.suratJalanNumber}
                                      </div>
                                    </div>
                                    {tx.securityNotes?.trim() && (
                                      <div className="mt-2 pt-1.5 border-t border-slate-200">
                                        <div className="p-1.5 rounded bg-amber-50 border border-amber-200 text-[10px] text-slate-800 leading-snug break-words">
                                          <span className="font-bold text-amber-900 inline-flex items-center gap-1 mr-1">
                                            <FileText className="w-2.5 h-2.5 text-amber-600 shrink-0" />
                                            Catatan:
                                          </span>
                                          <span>{tx.securityNotes.trim()}</span>
                                        </div>
                                      </div>
                                    )}
                                  </div>

                                  {/* Sub-Proses 2: Timbang Masuk */}
                                  <div className="p-3 rounded-lg bg-white border border-slate-300 space-y-1 shadow-xs flex flex-col justify-between">
                                    <div className="space-y-1">
                                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-900">
                                        <span className="flex items-center gap-1">
                                          <Scale className="w-3.5 h-3.5 text-blue-600" />
                                          2. Timbang In (Gross)
                                        </span>
                                        {checkpoints[1]?.durationFromPrevious && (
                                          <span className="px-1.5 py-0.2 rounded text-[10px] font-mono font-bold bg-amber-100 text-amber-900 border border-amber-300">
                                            {checkpoints[1]?.durationFromPrevious}
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-[10px] font-mono-num text-slate-700">
                                        Tgl: <strong className="text-slate-950 font-bold">{checkpoints[1]?.formattedDate || '-'}</strong>
                                      </div>
                                      <div className="text-[11px] font-mono-num text-slate-700">
                                        Waktu: <strong className="text-slate-950 font-bold">{checkpoints[1]?.formattedTime} {checkpoints[1]?.formattedTime !== '-' ? 'WIB' : ''}</strong>
                                      </div>
                                      <div className="text-[10px] text-slate-600 truncate">
                                        Gross: {tx.grossWeight > 0 ? `${(tx.grossWeight / 1000).toFixed(2)} Ton` : '-'}
                                      </div>
                                      <div className="text-[10px] text-slate-600 truncate">
                                        Operator: {tx.weighInOperator || 'JT-01'}
                                      </div>
                                    </div>
                                    {tx.weighInNotes?.trim() && (
                                      <div className="mt-2 pt-1.5 border-t border-slate-200">
                                        <div className="p-1.5 rounded bg-blue-50 border border-blue-200 text-[10px] text-slate-800 leading-snug break-words">
                                          <span className="font-bold text-blue-900 inline-flex items-center gap-1 mr-1">
                                            <FileText className="w-2.5 h-2.5 text-blue-600 shrink-0" />
                                            Catatan:
                                          </span>
                                          <span>{tx.weighInNotes.trim()}</span>
                                        </div>
                                      </div>
                                    )}
                                  </div>

                                  {/* Sub-Proses 3: Bongkar Muatan */}
                                  <div className="p-3 rounded-lg bg-white border border-slate-300 space-y-1 shadow-xs flex flex-col justify-between">
                                    <div className="space-y-1">
                                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-900">
                                        <span className="flex items-center gap-1">
                                          <Warehouse className="w-3.5 h-3.5 text-sky-600" />
                                          3. Bongkar Muatan
                                        </span>
                                        {checkpoints[2]?.durationFromPrevious && (
                                          <span className="px-1.5 py-0.2 rounded text-[10px] font-mono font-bold bg-amber-100 text-amber-900 border border-amber-300">
                                            {checkpoints[2]?.durationFromPrevious}
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-[10px] font-mono-num text-slate-700">
                                        Tgl: <strong className="text-slate-950 font-bold">{checkpoints[2]?.formattedDate || '-'}</strong>
                                      </div>
                                      <div className="text-[11px] font-mono-num text-slate-700">
                                        Waktu: <strong className="text-slate-950 font-bold">{checkpoints[2]?.formattedTime} {checkpoints[2]?.formattedTime !== '-' ? 'WIB' : ''}</strong>
                                      </div>
                                      <div className="text-[10px] text-slate-600 truncate">
                                        Lokasi: {formatStockpileLocation(tx.unloadingStockpile || tx.assignedStockpile)}
                                      </div>
                                      <div className="text-[10px] text-slate-600 truncate">
                                        Tally: {tx.unloadingChecker || '-'}
                                      </div>
                                    </div>
                                    {tx.unloadingNotes?.trim() && (
                                      <div className="mt-2 pt-1.5 border-t border-slate-200">
                                        <div className="p-1.5 rounded bg-sky-50 border border-sky-200 text-[10px] text-slate-800 leading-snug break-words">
                                          <span className="font-bold text-sky-900 inline-flex items-center gap-1 mr-1">
                                            <FileText className="w-2.5 h-2.5 text-sky-600 shrink-0" />
                                            Catatan:
                                          </span>
                                          <span>{tx.unloadingNotes.trim()}</span>
                                        </div>
                                      </div>
                                    )}
                                  </div>

                                  {/* Sub-Proses 4: Timbang Keluar */}
                                  <div className="p-3 rounded-lg bg-white border border-slate-300 space-y-1 shadow-xs flex flex-col justify-between">
                                    <div className="space-y-1">
                                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-900">
                                        <span className="flex items-center gap-1">
                                          <Scale className="w-3.5 h-3.5 text-emerald-600" />
                                          4. Timbang Out (Tare)
                                        </span>
                                        {checkpoints[3]?.durationFromPrevious && (
                                          <span className="px-1.5 py-0.2 rounded text-[10px] font-mono font-bold bg-amber-100 text-amber-900 border border-amber-300">
                                            {checkpoints[3]?.durationFromPrevious}
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-[10px] font-mono-num text-slate-700">
                                        Tgl: <strong className="text-slate-950 font-bold">{checkpoints[3]?.formattedDate || '-'}</strong>
                                      </div>
                                      <div className="text-[11px] font-mono-num text-slate-700">
                                        Waktu: <strong className="text-slate-950 font-bold">{checkpoints[3]?.formattedTime} {checkpoints[3]?.formattedTime !== '-' ? 'WIB' : ''}</strong>
                                      </div>
                                      <div className="text-[10px] text-slate-700 truncate font-mono">
                                        Netto: <strong className="text-emerald-700 font-bold">{(tx.nettoTons || 0).toFixed(2)} Ton</strong>
                                      </div>
                                      <div className="text-[10px] text-slate-600 truncate font-mono">
                                        Susut: {tx.shrinkagePercentage !== undefined ? `${tx.shrinkagePercentage > 0 ? '+' : ''}${tx.shrinkagePercentage.toFixed(2)}%` : '-'}
                                      </div>
                                    </div>
                                    {tx.weighOutNotes?.trim() && (
                                      <div className="mt-2 pt-1.5 border-t border-slate-200">
                                        <div className="p-1.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] text-slate-800 leading-snug break-words">
                                          <span className="font-bold text-emerald-900 inline-flex items-center gap-1 mr-1">
                                            <FileText className="w-2.5 h-2.5 text-emerald-600 shrink-0" />
                                            Catatan:
                                          </span>
                                          <span>{tx.weighOutNotes.trim()}</span>
                                        </div>
                                      </div>
                                    )}
                                  </div>

                                  {/* Sub-Proses 5: Gate Out Posko */}
                                  <div className="p-3 rounded-lg bg-white border border-slate-300 space-y-1 shadow-xs flex flex-col justify-between">
                                    <div className="space-y-1">
                                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-900">
                                        <span className="flex items-center gap-1">
                                          <Truck className="w-3.5 h-3.5 text-rose-600" />
                                          5. Gate Out Posko
                                        </span>
                                        {checkpoints[4]?.durationFromPrevious && (
                                          <span className="px-1.5 py-0.2 rounded text-[10px] font-mono font-bold bg-amber-100 text-amber-900 border border-amber-300">
                                            {checkpoints[4]?.durationFromPrevious}
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-[10px] font-mono-num text-slate-700">
                                        Tgl: <strong className="text-slate-950 font-bold">{checkpoints[4]?.formattedDate || '-'}</strong>
                                      </div>
                                      <div className="text-[11px] font-mono-num text-slate-700">
                                        Waktu: <strong className="text-slate-950 font-bold">{checkpoints[4]?.formattedTime} {checkpoints[4]?.formattedTime !== '-' ? 'WIB' : ''}</strong>
                                      </div>
                                      <div className="text-[10px] text-slate-600 truncate">
                                        Petugas: {tx.gateOutOfficer || 'Pos Security Utama'}
                                      </div>
                                      <div className="text-[10px] font-bold text-emerald-700 truncate">
                                        {isCompleted ? 'Resmi Keluar Gerbang' : 'Menunggu Checkout'}
                                      </div>
                                    </div>
                                    {tx.gateOutNotes?.trim() && (
                                      <div className="mt-2 pt-1.5 border-t border-slate-200">
                                        <div className="p-1.5 rounded bg-rose-50 border border-rose-200 text-[10px] text-slate-800 leading-snug break-words">
                                          <span className="font-bold text-rose-900 inline-flex items-center gap-1 mr-1">
                                            <FileText className="w-2.5 h-2.5 text-rose-600 shrink-0" />
                                            Catatan:
                                          </span>
                                          <span>{tx.gateOutNotes.trim()}</span>
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                </div>

                                {/* Independent Post-Process QC-PA Status Strip */}
                                <div className="p-2.5 rounded-lg bg-white border border-slate-300 space-y-1.5 text-[11px]">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                      <FlaskConical className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                                      <span className="font-bold text-slate-900">Uji Lab QC-PA (Pasca Proses):</span>
                                      {tx.qcTime || tx.labResults?.calorieGAR ? (
                                        <span className="text-slate-700 font-mono">
                                          Sample <strong className="text-slate-950">{tx.sampleId || '-'}</strong> · {tx.labResults?.calorieGAR || '-'} kcal · TM {tx.labResults?.totalMoisture !== undefined ? `${Number(tx.labResults.totalMoisture).toFixed(1)}%` : '-'} · <strong className="text-emerald-700">{tx.qcStatus || 'UPDATED'}</strong>
                                        </span>
                                      ) : (
                                        <span className="text-amber-800 font-semibold">
                                          Menunggu Update PIC QC (Estimasi Lab ≥24 Jam)
                                        </span>
                                      )}
                                    </div>
                                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-300">
                                      Independen · Diluar Hitungan Jam Proses
                                    </span>
                                  </div>
                                  {tx.qcDecisionNotes?.trim() && (
                                    <div className="pt-1.5 border-t border-slate-200">
                                      <div className="px-2 py-1 rounded bg-purple-50 border border-purple-200 text-[10px] text-slate-800 leading-snug break-words">
                                        <span className="font-bold text-purple-900 inline-flex items-center gap-1 mr-1">
                                          <FileText className="w-2.5 h-2.5 text-purple-600 shrink-0" />
                                          Catatan QC:
                                        </span>
                                        <span>{tx.qcDecisionNotes.trim()}</span>
                                      </div>
                                    </div>
                                  )}
                                </div>

                                {/* Card Footer Bar */}
                                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-[11px] text-slate-600 border-t border-slate-300 font-mono-num">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span>ID Transaksi: <strong className="text-slate-900 font-bold">{tx.id}</strong></span>
                                    {tx.ticketNumber && <span>· Tiket: <strong className="text-slate-900 font-bold">{formatDisplayTicketNumber(tx.ticketNumber)}</strong></span>}
                                    <span>· Tgl Kedatangan: <strong className="text-amber-900 font-bold">{formattedArrivalDate}</strong></span>
                                  </div>

                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => setSelectedTimelineTx(tx)}
                                      className="text-amber-700 hover:text-amber-900 font-bold underline font-sans text-xs cursor-pointer"
                                    >
                                      Buka Modal Timeline Grafis Lengkap →
                                    </button>
                                  </div>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer Bar (8 Data per Halaman) */}
            {filteredHistoryTrucks.length > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 mt-2 border-t border-slate-200">
              <div className="text-xs text-slate-600 font-mono-num">
                Menampilkan{' '}
                <strong className="text-slate-900 font-bold">
                  {historyStartIdx + 1}–{Math.min(historyStartIdx + HISTORY_PAGE_SIZE, filteredHistoryTrucks.length)}
                </strong>{' '}
                dari{' '}
                <strong className="text-slate-900 font-bold">{filteredHistoryTrucks.length}</strong> Armada
                <span className="text-slate-400 mx-1.5">·</span>
                <span>
                  Halaman <strong className="text-slate-900 font-bold">{safeHistoryPage}</strong> / {totalHistoryPages}
                </span>
              </div>

              {totalHistoryPages > 1 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safeHistoryPage <= 1}
                    onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      safeHistoryPage <= 1
                        ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                        : 'bg-white hover:bg-slate-100 text-slate-800 border-slate-300 cursor-pointer shadow-xs'
                    }`}
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>Sebelumnya</span>
                  </button>

                  <div className="flex items-center gap-1">
                    {historyPageNumbers.map((pageItem, idx) =>
                      pageItem === 'ellipsis' ? (
                        <span key={`ellipsis-${idx}`} className="px-1.5 text-xs text-slate-500 select-none">
                          …
                        </span>
                      ) : (
                        <button
                          key={pageItem}
                          type="button"
                          onClick={() => setHistoryPage(pageItem)}
                          className={`min-w-[32px] h-8 px-2 rounded-lg text-xs font-mono-num font-bold border transition-colors cursor-pointer ${
                            pageItem === safeHistoryPage
                              ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-xs'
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
                    disabled={safeHistoryPage >= totalHistoryPages}
                    onClick={() => setHistoryPage((p) => Math.min(totalHistoryPages, p + 1))}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      safeHistoryPage >= totalHistoryPages
                        ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                        : 'bg-white hover:bg-slate-100 text-slate-800 border-slate-300 cursor-pointer shadow-xs'
                    }`}
                  >
                    <span>Berikutnya</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
            )}
          </div>
        )}
      </div>

      {/* Modal Detailed Graphical Timeline */}
      {selectedTimelineTx && (
        <TransactionTimelineModal
          transaction={selectedTimelineTx}
          onClose={() => setSelectedTimelineTx(null)}
        />
      )}

      {/* Modal Konfirmasi Hapus Riwayat Bongkar */}
      {deletingTx && onDeleteTransaction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
          onClick={() => setDeletingTx(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-tx-modal-title"
            className="w-full max-w-md rounded-2xl bg-white border border-slate-300 shadow-2xl overflow-hidden text-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-rose-50/80">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-rose-100 border border-rose-200 flex items-center justify-center text-rose-700 shrink-0">
                  <Trash2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 id="delete-tx-modal-title" className="text-sm font-bold text-slate-900">
                    Hapus Data Riwayat Bongkar?
                  </h3>
                  <p className="text-xs text-slate-600">
                    Konfirmasi penghapusan transaksi armada
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDeletingTx(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 transition-colors cursor-pointer"
                title="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Nomor Polisi:</span>
                  <strong className="font-mono font-bold text-slate-900">{deletingTx.vehiclePlate}</strong>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">No. RIT:</span>
                  <strong className="font-mono font-bold text-sky-800">
                    {resolveTransactionRitInfo(deletingTx, transactions, schedules).ritCategory}
                  </strong>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Driver / PO:</span>
                  <strong className="text-slate-900">
                    {deletingTx.driverName} · {deletingTx.poNumber}
                  </strong>
                </div>
                {deletingTx.nettoWeight > 0 && (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Netto Terealisasi:</span>
                    <strong className="font-mono font-bold text-emerald-700">
                      {deletingTx.nettoWeight.toLocaleString('id-ID')} Kg ({(deletingTx.nettoWeight / 1000).toFixed(2)} Ton)
                    </strong>
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-rose-200 bg-rose-50/80 p-3 text-rose-900 leading-relaxed">
                Data transaksi ini akan dihapus permanen.
                {deletingTx.status === 'COMPLETED' && deletingTx.nettoWeight > 0
                  ? ' Realisasi tonase PO akan otomatis dikurangi sesuai berat netto transaksi ini.'
                  : ''}
                {deletingTx.scheduleId
                  ? ' Status jadwal pengiriman terkait juga akan dikembalikan ke Terjadwal.'
                  : ''}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-200 bg-slate-50">
              <button
                type="button"
                onClick={() => setDeletingTx(null)}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  const targetId = deletingTx.id;
                  setDeletingTx(null);
                  onDeleteTransaction(targetId);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white transition-colors shadow-xs cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Ya, Hapus Data</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
