import React, { useState, useEffect, useMemo } from 'react';
import { 
  ShieldCheck, 
  Truck, 
  Scale, 
  Plus, 
  Search, 
  Building2, 
  ArrowRight, 
  CheckCircle2, 
  AlertTriangle, 
  AlertOctagon,
  BellRing,
  Layers, 
  FileText, 
  Printer, 
  Clock, 
  Calendar,
  X,
  Pencil,
  Trash2,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';
import { CoalTransaction, PurchaseOrder, ArrivalSchedule } from '../types/coal';
import { calculateDuration } from '../utils/timeUtils';
import { getScheduleRitDetails, resolveTransactionRitInfo } from '../utils/ritUtils';
import { getISOWeekInfo } from '../utils/weeklySupplierPdfUtils';
import { evaluatePoQuotaStatus, PoQuotaCheckResult } from '../utils/poQuotaUtils';
import { TransactionTimelineModal } from './TransactionTimelineModal';

interface PosSecurityProps {
  transactions: CoalTransaction[];
  purchaseOrders: PurchaseOrder[];
  schedules: ArrivalSchedule[];
  onCheckInTruck: (newTx: CoalTransaction) => void;
  onAdvanceToWeighIn: (txId: string) => void;
  preselectedSchedule?: ArrivalSchedule | null;
  onCompleteGateOut?: (txId: string, officerName: string, gateOutTimeIso?: string, gateOutNotes?: string) => void;
  onOpenTicket?: (tx: CoalTransaction) => void;
  onUpdateSchedule?: (updatedSch: ArrivalSchedule) => void;
  onDeleteSchedule?: (schId: string) => void;
  initialSubTab?: 'GATE_IN' | 'GATE_OUT';
}

const getLocalDateStr = (d = new Date()) => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getLocalTimeStr = (d = new Date()) => {
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
};

const isSameLocalDate = (isoString?: string, refDate = new Date()) => {
  if (!isoString) return false;
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) return false;
  return (
    parsed.getFullYear() === refDate.getFullYear() &&
    parsed.getMonth() === refDate.getMonth() &&
    parsed.getDate() === refDate.getDate()
  );
};

const getScheduleRitLabel = (sch: ArrivalSchedule, allSchedules: ArrivalSchedule[]) => {
  const poSchedules = allSchedules.filter((s) => s.poId === sch.poId);
  const ritIndex = poSchedules.findIndex((s) => s.id === sch.id) + 1;
  const fallbackRit = `Pengiriman Rit Ke-${ritIndex > 0 ? ritIndex : 1}`;
  if (sch.remarks && /\bRIT\b/i.test(sch.remarks)) {
    return sch.remarks.trim();
  }
  return sch.remarks && sch.remarks.trim()
    ? `${fallbackRit} · ${sch.remarks.trim()}`
    : fallbackRit;
};

export const PosSecurity: React.FC<PosSecurityProps> = ({
  transactions,
  purchaseOrders,
  schedules,
  onCheckInTruck,
  onAdvanceToWeighIn,
  preselectedSchedule,
  onCompleteGateOut,
  onOpenTicket,
  onUpdateSchedule,
  onDeleteSchedule,
  initialSubTab = 'GATE_IN',
}) => {
  const [subTab, setSubTab] = useState<'GATE_IN' | 'GATE_OUT'>(initialSubTab);
  const [searchTerm, setSearchTerm] = useState('');
  const [supplierFilter, setSupplierFilter] = useState<string>('ALL');
  const [isCheckInOpen, setIsCheckInOpen] = useState(false);
  const [checkInError, setCheckInError] = useState<string | null>(null);
  const [pendingExcessConfirm, setPendingExcessConfirm] = useState<{
    tx: CoalTransaction;
    check: PoQuotaCheckResult;
  } | null>(null);
  const [historyScope, setHistoryScope] = useState<'TODAY' | 'ALL'>('ALL');
  const GATE_OUT_ITEMS_PER_PAGE = 10;
  const [gateOutPage, setGateOutPage] = useState(1);
  // Gate In registration history scope, pagination (10/page) & per-column search filters
  const GATE_IN_ITEMS_PER_PAGE = 10;
  const [gateInHistoryScope, setGateInHistoryScope] = useState<'TODAY' | 'ALL'>('ALL');
  const [gateInPage, setGateInPage] = useState(1);
  const [giColDate, setGiColDate] = useState('');
  const [giColTime, setGiColTime] = useState('');
  const [giColPlate, setGiColPlate] = useState('');
  const [giColDriver, setGiColDriver] = useState('');
  const [giColPoSupplier, setGiColPoSupplier] = useState('');
  const [giColSj, setGiColSj] = useState('');
  const [giColOfficer, setGiColOfficer] = useState('');
  const [giColStatus, setGiColStatus] = useState('');
  // Per-column search filters for Gate Out completed history table
  const [histColDate, setHistColDate] = useState('');
  const [histColWeek, setHistColWeek] = useState('');
  const [histColPlate, setHistColPlate] = useState('');
  const [histColDriver, setHistColDriver] = useState('');
  const [histColRitase, setHistColRitase] = useState('');
  const [histColPoSupplier, setHistColPoSupplier] = useState('');
  const [histColNetto, setHistColNetto] = useState('');
  const [histColGateIn, setHistColGateIn] = useState('');
  const [histColGateOut, setHistColGateOut] = useState('');
  const [histColDuration, setHistColDuration] = useState('');
  const [timelineModalTx, setTimelineModalTx] = useState<CoalTransaction | null>(null);
  const [gateOutOperators, setGateOutOperators] = useState<Record<string, string>>({});
  const [gateOutOperatorErrors, setGateOutOperatorErrors] = useState<Record<string, boolean>>({});
  const [gateOutDates, setGateOutDates] = useState<Record<string, string>>({});
  const [gateOutTimes, setGateOutTimes] = useState<Record<string, string>>({});
  const [gateOutNotesMap, setGateOutNotesMap] = useState<Record<string, string>>({});
  const [editingSchedule, setEditingSchedule] = useState<ArrivalSchedule | null>(null);
  const [editScheduleForm, setEditScheduleForm] = useState<{
    etaDate: string;
    estimatedTonnage: string;
    estimatedTruckCount: string;
    status: ArrivalSchedule['status'];
    remarks: string;
  }>({
    etaDate: getLocalDateStr(),
    estimatedTonnage: '33000',
    estimatedTruckCount: '1',
    status: 'SCHEDULED',
    remarks: '',
  });
  const [editScheduleError, setEditScheduleError] = useState<string | null>(null);
  const [deletingSchedule, setDeletingSchedule] = useState<ArrivalSchedule | null>(null);

  // Form State
  const [formData, setFormData] = useState<{
    poId: string;
    scheduleId: string;
    gateInDate: string; // Tanggal Masuk Gerbang (Check-In)
    gateInTime: string; // Jam Masuk Gerbang (Check-In)
    vehiclePlate: string;
    driverName: string;
    driverPhone: string;
    driverIdNumber: string;
    transporterName: string;
    tarpCondition: 'BAIK_RAPAT' | 'RUSAK_ROBEK' | 'TANPA_TERPAL';
    securityOfficer: string;
    securityNotes: string;
    suratJalanNumber: string;
    scheduledDeliveryDate: string; // Tanggal Jadwal Pengiriman Sistem (dari sistem jadwal kirim)
    suratJalanWeightKg: string | number;
  }>({
    poId: purchaseOrders[0]?.id || '',
    scheduleId: '',
    gateInDate: getLocalDateStr(),
    gateInTime: getLocalTimeStr(),
    vehiclePlate: '',
    driverName: '',
    driverPhone: '',
    driverIdNumber: '',
    transporterName: '',
    tarpCondition: 'BAIK_RAPAT',
    securityOfficer: '', // Kosong untuk penulisan manual
    securityNotes: '',
    suratJalanNumber: '',
    scheduledDeliveryDate: getLocalDateStr(),
    suratJalanWeightKg: '', // Kosong untuk penulisan manual
  });

  const activePos = purchaseOrders.filter((p) => p.status === 'ACTIVE');

  // Sync subTab if initialSubTab prop changes
  useEffect(() => {
    if (initialSubTab) {
      setSubTab(initialSubTab);
    }
  }, [initialSubTab]);

  // Handle preselected schedule passed from Jadwal Kedatangan
  useEffect(() => {
    if (preselectedSchedule) {
      const schDate = preselectedSchedule.etaDateTime
        ? (preselectedSchedule.etaDateTime.includes('T') ? preselectedSchedule.etaDateTime.split('T')[0] : preselectedSchedule.etaDateTime)
        : new Date().toISOString().slice(0, 10);

      setFormData((prev) => ({
        ...prev,
        poId: preselectedSchedule.poId,
        scheduleId: preselectedSchedule.id,
        gateInDate: getLocalDateStr(),
        gateInTime: getLocalTimeStr(),
        scheduledDeliveryDate: schDate,
        // Dikosongkan agar diisikan secara manual
        suratJalanWeightKg: '',
        securityOfficer: '',
      }));
      setSubTab('GATE_IN');
      setIsCheckInOpen(true);
    }
  }, [preselectedSchedule]);

  // Trucks currently at TIMBANG_MASUK
  const inboundTrucks = transactions.filter((t) => t.status === 'TIMBANG_MASUK');

  // All Gate-In registered trucks (sorted newest gateInTime first)
  const allGateInTrucks = [...transactions].sort(
    (a, b) => new Date(b.gateInTime || 0).getTime() - new Date(a.gateInTime || 0).getTime()
  );
  const todayGateInTrucks = allGateInTrucks.filter((t) => isSameLocalDate(t.gateInTime));
  const displayedGateInTrucks =
    gateInHistoryScope === 'TODAY' ? todayGateInTrucks : allGateInTrucks;

  const isAnyGateInFilterActive = Boolean(
    giColDate ||
      giColTime ||
      giColPlate ||
      giColDriver ||
      giColPoSupplier ||
      giColSj ||
      giColOfficer ||
      giColStatus
  );

  const handleResetGateInFilters = () => {
    setGiColDate('');
    setGiColTime('');
    setGiColPlate('');
    setGiColDriver('');
    setGiColPoSupplier('');
    setGiColSj('');
    setGiColOfficer('');
    setGiColStatus('');
  };

  const getGateInStatusMeta = (status: CoalTransaction['status']) => {
    switch (status) {
      case 'GATE_IN':
        return { label: 'Gate In', cls: 'bg-blue-50 text-blue-800 border-blue-300' };
      case 'TIMBANG_MASUK':
        return { label: 'Timbang Masuk', cls: 'bg-amber-50 text-amber-900 border-amber-300' };
      case 'BONGKAR':
      case 'QC_CHECK':
        return { label: 'Proses Bongkar', cls: 'bg-sky-50 text-sky-900 border-sky-300' };
      case 'TIMBANG_KELUAR':
        return { label: 'Timbang Keluar', cls: 'bg-teal-50 text-teal-900 border-teal-300' };
      case 'GATE_OUT':
        return { label: 'Menunggu Gate Out', cls: 'bg-indigo-50 text-indigo-900 border-indigo-300' };
      case 'COMPLETED':
        return { label: 'Selesai (Keluar)', cls: 'bg-emerald-50 text-emerald-900 border-emerald-300' };
      case 'REJECTED':
        return { label: 'Ditolak / Retur', cls: 'bg-rose-50 text-rose-900 border-rose-300' };
      default:
        return { label: status, cls: 'bg-slate-100 text-slate-800 border-slate-300' };
    }
  };

  const filteredGateInTrucks = displayedGateInTrucks.filter((tx) => {
    if (giColDate.trim()) {
      const q = giColDate.toLowerCase().trim();
      const formattedDate = new Date(tx.gateInTime).toLocaleDateString('id-ID').toLowerCase();
      const isoDate = (tx.gateInTime || '').slice(0, 10).toLowerCase();
      if (!formattedDate.includes(q) && !isoDate.includes(q)) return false;
    }
    if (giColTime.trim()) {
      const q = giColTime.toLowerCase().trim();
      const timeIn = new Date(tx.gateInTime).toLocaleTimeString('id-ID').toLowerCase();
      if (!timeIn.includes(q)) return false;
    }
    if (giColPlate.trim()) {
      const q = giColPlate.toLowerCase().trim();
      if (!(tx.vehiclePlate || '').toLowerCase().includes(q)) return false;
    }
    if (giColDriver.trim()) {
      const q = giColDriver.toLowerCase().trim();
      const combined = `${tx.driverName || ''} ${tx.transporterName || ''}`.toLowerCase();
      if (!combined.includes(q)) return false;
    }
    if (giColPoSupplier.trim()) {
      const q = giColPoSupplier.toLowerCase().trim();
      const combined = `${tx.poNumber || ''} ${tx.supplierName || ''}`.toLowerCase();
      if (!combined.includes(q)) return false;
    }
    if (giColSj.trim()) {
      const q = giColSj.toLowerCase().trim();
      const tons = ((tx.suratJalanWeight || 0) / 1000).toFixed(2);
      const combined = `${tx.suratJalanNumber || ''} ${tx.suratJalanWeight || ''} ${tons}`.toLowerCase();
      if (!combined.includes(q)) return false;
    }
    if (giColOfficer.trim()) {
      const q = giColOfficer.toLowerCase().trim();
      if (!(tx.securityOfficer || '').toLowerCase().includes(q)) return false;
    }
    if (giColStatus) {
      if (giColStatus === 'BONGKAR') {
        if (tx.status !== 'BONGKAR' && tx.status !== 'QC_CHECK') return false;
      } else if (tx.status !== giColStatus) {
        return false;
      }
    }
    return true;
  });

  // Reset pagination to page 1 when Gate In history scope or column filters change
  useEffect(() => {
    setGateInPage(1);
  }, [
    gateInHistoryScope,
    giColDate,
    giColTime,
    giColPlate,
    giColDriver,
    giColPoSupplier,
    giColSj,
    giColOfficer,
    giColStatus,
  ]);

  const totalGateInPages = Math.max(
    1,
    Math.ceil(filteredGateInTrucks.length / GATE_IN_ITEMS_PER_PAGE)
  );
  const safeGateInPage = Math.min(gateInPage, totalGateInPages);
  const gateInStartIdx = (safeGateInPage - 1) * GATE_IN_ITEMS_PER_PAGE;
  const gateInEndIdx = Math.min(
    gateInStartIdx + GATE_IN_ITEMS_PER_PAGE,
    filteredGateInTrucks.length
  );
  const paginatedGateInTrucks = filteredGateInTrucks.slice(gateInStartIdx, gateInEndIdx);

  const gateInPageNumbers = useMemo(() => {
    const pages: (number | 'ellipsis')[] = [];
    if (totalGateInPages <= 7) {
      for (let i = 1; i <= totalGateInPages; i++) pages.push(i);
    } else {
      pages.push(1);
      if (safeGateInPage > 3) pages.push('ellipsis');
      const start = Math.max(2, safeGateInPage - 1);
      const end = Math.min(totalGateInPages - 1, safeGateInPage + 1);
      for (let i = start; i <= end; i++) pages.push(i);
      if (safeGateInPage < totalGateInPages - 2) pages.push('ellipsis');
      pages.push(totalGateInPages);
    }
    return pages;
  }, [totalGateInPages, safeGateInPage]);

  // Trucks ready for Gate Out (have completed tare weigh-out)
  const gateOutWaitingTrucks = transactions.filter((t) => t.status === 'GATE_OUT');

  // Completed trucks that exited
  const completedTrucks = transactions.filter((t) => t.status === 'COMPLETED');
  const completedTodayTrucks = completedTrucks.filter((t) =>
    isSameLocalDate(t.gateOutTime || t.gateInTime)
  );
  const displayedCompletedTrucks =
    historyScope === 'TODAY' ? completedTodayTrucks : completedTrucks;

  const isAnyHistFilterActive = Boolean(
    histColDate ||
      histColWeek ||
      histColPlate ||
      histColDriver ||
      histColRitase ||
      histColPoSupplier ||
      histColNetto ||
      histColGateIn ||
      histColGateOut ||
      histColDuration
  );

  const handleResetHistFilters = () => {
    setHistColDate('');
    setHistColWeek('');
    setHistColPlate('');
    setHistColDriver('');
    setHistColRitase('');
    setHistColPoSupplier('');
    setHistColNetto('');
    setHistColGateIn('');
    setHistColGateOut('');
    setHistColDuration('');
  };

  const getHistWeekMeta = (isoDate?: string) => {
    if (!isoDate) return null;
    const parsed = new Date(isoDate);
    if (Number.isNaN(parsed.getTime())) return null;
    return getISOWeekInfo(parsed);
  };

  const filteredCompletedTrucks = displayedCompletedTrucks.filter((tx) => {
    if (histColDate.trim()) {
      const q = histColDate.toLowerCase().trim();
      const formattedDate = new Date(tx.gateInTime).toLocaleDateString('id-ID').toLowerCase();
      const isoDate = (tx.gateInTime || '').slice(0, 10).toLowerCase();
      if (!formattedDate.includes(q) && !isoDate.includes(q)) return false;
    }
    if (histColWeek.trim()) {
      const q = histColWeek.toLowerCase().trim();
      const wkInfo = getHistWeekMeta(tx.gateInTime || tx.suratJalanDate);
      if (!wkInfo) return false;
      const searchable = `w-${wkInfo.weekNumber} w${wkInfo.weekNumber} week ${wkInfo.weekNumber} minggu ${wkInfo.weekNumber} ${wkInfo.shortLabel} ${wkInfo.rangeShort}`.toLowerCase();
      if (!searchable.includes(q)) return false;
    }
    if (histColPlate.trim()) {
      const q = histColPlate.toLowerCase().trim();
      if (!(tx.vehiclePlate || '').toLowerCase().includes(q)) return false;
    }
    if (histColDriver.trim()) {
      const q = histColDriver.toLowerCase().trim();
      if (!(tx.driverName || '').toLowerCase().includes(q)) return false;
    }
    if (histColRitase.trim()) {
      const q = histColRitase.toLowerCase().trim();
      const ritInfo = resolveTransactionRitInfo(tx, transactions, schedules);
      const combined = `${ritInfo.ritCategory} rit ${ritInfo.ritNumber} ${ritInfo.ritRemarks}`.toLowerCase();
      if (!combined.includes(q)) return false;
    }
    if (histColPoSupplier.trim()) {
      const q = histColPoSupplier.toLowerCase().trim();
      const combined = `${tx.poNumber || ''} ${tx.supplierName || ''}`.toLowerCase();
      if (!combined.includes(q)) return false;
    }
    if (histColNetto.trim()) {
      const q = histColNetto.toLowerCase().trim();
      const tonsDot = (tx.nettoTons || 0).toFixed(2);
      const tonsComma = tonsDot.replace('.', ',');
      const kgRaw = String(tx.nettoWeight || '');
      const kgFormatted = Number(tx.nettoWeight || 0).toLocaleString('id-ID');
      const combined = `${tonsDot} ${tonsComma} ton ${kgRaw} ${kgFormatted} kg`.toLowerCase();
      if (!combined.includes(q)) return false;
    }
    if (histColGateIn.trim()) {
      const q = histColGateIn.toLowerCase().trim();
      const timeIn = new Date(tx.gateInTime).toLocaleTimeString('id-ID').toLowerCase();
      if (!timeIn.includes(q)) return false;
    }
    if (histColGateOut.trim()) {
      const q = histColGateOut.toLowerCase().trim();
      const timeOut = tx.gateOutTime
        ? new Date(tx.gateOutTime).toLocaleTimeString('id-ID').toLowerCase()
        : '-';
      if (!timeOut.includes(q)) return false;
    }
    if (histColDuration.trim()) {
      const q = histColDuration.toLowerCase().trim();
      const durText = calculateDuration(tx.gateInTime, tx.gateOutTime).text.toLowerCase();
      if (!durText.includes(q)) return false;
    }
    return true;
  });

  // Reset pagination to page 1 when Gate Out history scope or column filters change
  useEffect(() => {
    setGateOutPage(1);
  }, [
    historyScope,
    histColDate,
    histColWeek,
    histColPlate,
    histColDriver,
    histColRitase,
    histColPoSupplier,
    histColNetto,
    histColGateIn,
    histColGateOut,
    histColDuration,
  ]);

  const totalGateOutPages = Math.max(
    1,
    Math.ceil(filteredCompletedTrucks.length / GATE_OUT_ITEMS_PER_PAGE)
  );
  const safeGateOutPage = Math.min(gateOutPage, totalGateOutPages);
  const gateOutStartIdx = (safeGateOutPage - 1) * GATE_OUT_ITEMS_PER_PAGE;
  const gateOutEndIdx = Math.min(
    gateOutStartIdx + GATE_OUT_ITEMS_PER_PAGE,
    filteredCompletedTrucks.length
  );
  const paginatedCompletedTrucks = filteredCompletedTrucks.slice(
    gateOutStartIdx,
    gateOutEndIdx
  );

  const gateOutPageNumbers = useMemo(() => {
    const pages: (number | 'ellipsis')[] = [];
    if (totalGateOutPages <= 7) {
      for (let i = 1; i <= totalGateOutPages; i++) pages.push(i);
    } else {
      pages.push(1);
      if (safeGateOutPage > 3) pages.push('ellipsis');
      const start = Math.max(2, safeGateOutPage - 1);
      const end = Math.min(totalGateOutPages - 1, safeGateOutPage + 1);
      for (let i = start; i <= end; i++) pages.push(i);
      if (safeGateOutPage < totalGateOutPages - 2) pages.push('ellipsis');
      pages.push(totalGateOutPages);
    }
    return pages;
  }, [totalGateOutPages, safeGateOutPage]);

  // Tanggal Hari Ini (waktu lokal perangkat, otomatis refresh jika berganti hari)
  const getLocalTodayKey = (): string => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  };

  const [todayDateKey, setTodayDateKey] = useState<string>(() => getLocalTodayKey());

  useEffect(() => {
    const timer = window.setInterval(() => {
      const currentKey = getLocalTodayKey();
      setTodayDateKey((prev) => (prev === currentKey ? prev : currentKey));
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const extractEtaDateKey = (raw?: string): string => {
    if (!raw) return '';
    const trimmed = raw.trim();
    const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) {
      return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
    }
    const idMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (idMatch) {
      return `${idMatch[3]}-${idMatch[2].padStart(2, '0')}-${idMatch[1].padStart(2, '0')}`;
    }
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      const y = parsed.getFullYear();
      const m = String(parsed.getMonth() + 1).padStart(2, '0');
      const d = String(parsed.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
    return '';
  };

  const extractRitOrderNumber = (sch: ArrivalSchedule): number => {
    const label = getScheduleRitLabel(sch, schedules);
    const m = label.match(/RIT\s*(?:KE[-\s]*)?(\d+)/i);
    if (m) return Number(m[1]);
    return 999;
  };

  // Schedules ready for Gate In — urutkan kiriman hari ini & terdekat di posisi paling depan (Rit 1, Rit 2, dst.)
  const linkedScheduleIds = new Set(
    transactions.map((t) => t.scheduleId).filter((id): id is string => Boolean(id))
  );
  const pendingSchedules = schedules
    .filter(
      (s) =>
        !linkedScheduleIds.has(s.id) &&
        (s.status === 'ON_WAY' || s.status === 'SCHEDULED' || s.status === 'OVERDUE')
    )
    .sort((a, b) => {
      const etaA = extractEtaDateKey(a.etaDateTime);
      const etaB = extractEtaDateKey(b.etaDateTime);

      // Tier 0: Hari ini (paling depan), Tier 1: Terdekat berikutnya (ascending), Tier 2: Lewat jadwal (terbaru dulu)
      const tierOf = (etaKey: string) => {
        if (!etaKey) return 3;
        if (etaKey === todayDateKey) return 0;
        if (etaKey > todayDateKey) return 1;
        return 2;
      };

      const tierA = tierOf(etaA);
      const tierB = tierOf(etaB);
      if (tierA !== tierB) return tierA - tierB;

      if (etaA !== etaB) {
        // Untuk yang akan datang (tier 1): tanggal terdekat dulu (ascending)
        // Untuk lewat jadwal (tier 2): tanggal paling dekat dengan hari ini dulu (descending)
        return tierA === 2 ? etaB.localeCompare(etaA) : etaA.localeCompare(etaB);
      }

      // Di tanggal yang sama: urutkan berdasarkan nomor Rit (Rit 1, Rit 2, Rit 3...)
      const ritA = extractRitOrderNumber(a);
      const ritB = extractRitOrderNumber(b);
      if (ritA !== ritB) return ritA - ritB;

      // Tie-breaker konsisten berdasarkan No. PO lalu ID
      const poCmp = (a.poNumber || '').localeCompare(b.poNumber || '');
      if (poCmp !== 0) return poCmp;
      return a.id.localeCompare(b.id);
    });

  // Unique supplier names registered in PO / Schedules for dropdown filter
  const supplierPendingCounts = pendingSchedules.reduce<Record<string, number>>((acc, s) => {
    const name = (s.supplierName || '').trim();
    if (name) {
      acc[name] = (acc[name] || 0) + 1;
    }
    return acc;
  }, {});

  const registeredSupplierOptions = Array.from(
    new Set(
      [
        ...pendingSchedules.map((s) => (s.supplierName || '').trim()),
        ...schedules.map((s) => (s.supplierName || '').trim()),
        ...purchaseOrders.map((po) => (po.supplierName || '').trim()),
      ].filter(Boolean)
    )
  ).sort((a, b) => a.localeCompare(b, 'id-ID'));

  const filteredPendingSchedules =
    supplierFilter === 'ALL'
      ? pendingSchedules
      : pendingSchedules.filter((s) => (s.supplierName || '').trim() === supplierFilter);

  const selectedSchedule = schedules.find((s) => s.id === formData.scheduleId) || null;
  const selectedScheduleRitLabel = selectedSchedule
    ? getScheduleRitLabel(selectedSchedule, schedules)
    : null;

  const handleSelectSchedule = (schId: string) => {
    const found = schedules.find((s) => s.id === schId);
    if (!found) {
      setFormData((prev) => ({
        ...prev,
        scheduleId: '',
      }));
      return;
    }
    const schDate = found.etaDateTime
      ? (found.etaDateTime.includes('T') ? found.etaDateTime.split('T')[0] : found.etaDateTime)
      : new Date().toISOString().slice(0, 10);

    setFormData((prev) => ({
      ...prev,
      scheduleId: found.id,
      poId: found.poId,
      scheduledDeliveryDate: schDate,
      // Dikosongkan agar diisikan secara manual
      suratJalanWeightKg: '',
      securityOfficer: '',
    }));
  };

  const handleOpenCheckInForSchedule = (sch: ArrivalSchedule) => {
    const schDate = sch.etaDateTime
      ? (sch.etaDateTime.includes('T') ? sch.etaDateTime.split('T')[0] : sch.etaDateTime)
      : new Date().toISOString().slice(0, 10);

    setFormData((prev) => ({
      ...prev,
      scheduleId: sch.id,
      poId: sch.poId,
      gateInDate: getLocalDateStr(),
      gateInTime: getLocalTimeStr(),
      scheduledDeliveryDate: schDate,
      // Dikosongkan agar diisikan secara manual
      suratJalanWeightKg: '',
      securityOfficer: '',
    }));
    setCheckInError(null);
    setIsCheckInOpen(true);
  };

  const handleOpenEditSchedule = (sch: ArrivalSchedule) => {
    const etaDate = sch.etaDateTime
      ? sch.etaDateTime.includes('T')
        ? sch.etaDateTime.split('T')[0]
        : sch.etaDateTime.slice(0, 10)
      : getLocalDateStr();
    setEditScheduleForm({
      etaDate,
      estimatedTonnage: String(sch.estimatedTonnage || 0),
      estimatedTruckCount: String(sch.estimatedTruckCount || 1),
      status: sch.status,
      remarks: sch.remarks || '',
    });
    setEditScheduleError(null);
    setEditingSchedule(sch);
  };

  const handleSaveEditSchedule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSchedule || !onUpdateSchedule) return;

    const tonnage = Number(editScheduleForm.estimatedTonnage);
    const truckCount = Math.max(1, parseInt(editScheduleForm.estimatedTruckCount, 10) || 1);
    if (!editScheduleForm.etaDate) {
      setEditScheduleError('Tanggal Estimasi Tiba (ETA) wajib diisi.');
      return;
    }
    if (!Number.isFinite(tonnage) || tonnage <= 0) {
      setEditScheduleError('Estimasi berat muatan (Kg) harus lebih dari 0.');
      return;
    }

    onUpdateSchedule({
      ...editingSchedule,
      etaDateTime: editScheduleForm.etaDate,
      estimatedTonnage: tonnage,
      estimatedTruckCount: truckCount,
      status: editScheduleForm.status,
      remarks: editScheduleForm.remarks.trim().toUpperCase(),
    });
    setEditingSchedule(null);
    setEditScheduleError(null);
  };

  // Notifikasi Proaktif: evaluasi kuota PO (termasuk kategori batas aman toleransi +/- 5% vs kelebihan)
  const poQuotaEvaluations = useMemo(() => {
    return purchaseOrders
      .filter((po) => po.status !== 'CLOSED')
      .map((po) =>
        evaluatePoQuotaStatus(po, schedules, transactions, {
          incomingWeightKg: 0,
          incomingRitCount: 0,
        })
      );
  }, [purchaseOrders, schedules, transactions]);

  const poExcessAlerts = useMemo(
    () => poQuotaEvaluations.filter((res) => res.hasExcessAlert),
    [poQuotaEvaluations]
  );

  const poWithinToleranceSafeAlerts = useMemo(
    () => poQuotaEvaluations.filter((res) => res.isWithinToleranceSafe),
    [poQuotaEvaluations]
  );

  const parseSuratJalanWeightInput = (
    raw: string | number
  ): { valid: boolean; kg: number } => {
    const str = String(raw ?? '').trim();
    if (!str) return { valid: false, kg: 0 };
    if (str === '-') return { valid: true, kg: 0 };
    const normalized = str.replace(/,/g, '.');
    if (!/^\d+(\.\d+)?$/.test(normalized)) {
      return { valid: false, kg: 0 };
    }
    const parsed = Number(normalized);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return { valid: false, kg: 0 };
    }
    return { valid: true, kg: parsed };
  };

  // Notifikasi Real-Time saat Tim Posko melakukan pengecekan / input pada Formulir Gate-In
  const activeFormPo = useMemo(
    () => purchaseOrders.find((p) => p.id === formData.poId) || null,
    [purchaseOrders, formData.poId]
  );

  const activeFormQuotaCheck = useMemo(() => {
    if (!activeFormPo) return null;
    return evaluatePoQuotaStatus(activeFormPo, schedules, transactions, {
      incomingWeightKg: parseSuratJalanWeightInput(formData.suratJalanWeightKg).kg,
      incomingRitCount: 1,
      hasSelectedSchedule: Boolean(formData.scheduleId),
    });
  }, [activeFormPo, schedules, transactions, formData.suratJalanWeightKg, formData.scheduleId]);

  const finalizeCheckIn = (txToSave: CoalTransaction) => {
    onCheckInTruck(txToSave);
    setPendingExcessConfirm(null);
    setIsCheckInOpen(false);

    // Reset plate and driver (biarkan berat & petugas kosong untuk penulisan manual berikutnya)
    setFormData((prev) => ({
      ...prev,
      gateInDate: getLocalDateStr(),
      gateInTime: getLocalTimeStr(),
      vehiclePlate: '',
      driverName: '',
      driverPhone: '',
      scheduleId: '',
      suratJalanNumber: `SJ-${Math.floor(1000 + Math.random() * 9000)}`,
      suratJalanWeightKg: '',
      securityOfficer: '',
      securityNotes: '',
    }));
  };

  const handleCheckInSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setCheckInError(null);
    const selectedPo = purchaseOrders.find((p) => p.id === formData.poId);
    if (!selectedPo) {
      setCheckInError('Pilih Purchase Order yang valid sebelum melakukan Check-In.');
      return;
    }
    if (!formData.vehiclePlate.trim() || !formData.driverName.trim()) {
      setCheckInError('Nomor Polisi (Plat Truk) dan Nama Driver wajib diisi.');
      return;
    }

    const parsedSjWeight = parseSuratJalanWeightInput(formData.suratJalanWeightKg);
    if (!parsedSjWeight.valid) {
      setCheckInError('Berat Muatan di Surat Jalan wajib diisi angka (minimal 0) atau tanda "-".');
      return;
    }

    const now = new Date();
    const dateCode = getLocalDateStr(now).slice(2).replace(/-/g, '');
    const ticketPrefix = `SJA-${dateCode}-`;
    const legacyPrefix = `WB-${dateCode}-`;
    const maxTicketSeq = transactions.reduce((max, tx) => {
      const rawTicket = tx.ticketNumber || '';
      const matchedPrefix = rawTicket.startsWith(ticketPrefix)
        ? ticketPrefix
        : rawTicket.startsWith(legacyPrefix)
          ? legacyPrefix
          : null;
      if (matchedPrefix) {
        const seq = parseInt(rawTicket.slice(matchedPrefix.length), 10);
        if (!Number.isNaN(seq) && seq > max) return seq;
      }
      return max;
    }, 0);
    const maxQueueSeq = transactions.reduce((max, tx) => {
      const m = tx.queueNumber?.match(/^Q-(\d+)$/i);
      if (m) {
        const seq = parseInt(m[1], 10);
        if (!Number.isNaN(seq) && seq > max) return seq;
      }
      return max;
    }, 0);
    const ticketNumber = `${ticketPrefix}${String(maxTicketSeq + 1).padStart(3, '0')}`;
    const queueNumber = `Q-${String(maxQueueSeq + 1).padStart(3, '0')}`;

    const matchedSchedule = schedules.find((s) => s.id === formData.scheduleId);
    const matchedRit = matchedSchedule ? getScheduleRitDetails(matchedSchedule, schedules) : null;

    const newTransaction: CoalTransaction = {
      id: `TRX-${Date.now()}`,
      ticketNumber,
      queueNumber,
      scheduleId: formData.scheduleId || undefined,
      poId: selectedPo.id,
      poNumber: selectedPo.poNumber,
      supplierName: selectedPo.supplierName,
      transporterName: formData.transporterName,
      vehiclePlate: formData.vehiclePlate.toUpperCase().trim(),
      driverName: formData.driverName,
      driverPhone: formData.driverPhone,
      driverIdNumber: formData.driverIdNumber || `ID-${Math.floor(100000 + Math.random() * 900000)}`,
      
      // Pos Security (Gate In)
      gateInTime: (() => {
        const dateObj = new Date();
        if (formData.gateInDate) {
          const [y, m, d] = formData.gateInDate.split('-').map(Number);
          if (y && m && d) {
            dateObj.setFullYear(y, m - 1, d);
          }
        }
        if (formData.gateInTime) {
          const [hh, mm] = formData.gateInTime.split(':').map(Number);
          if (!Number.isNaN(hh) && !Number.isNaN(mm)) {
            dateObj.setHours(hh, mm, 0, 0);
          }
        }
        return dateObj.toISOString();
      })(),
      securityOfficer: formData.securityOfficer,
      tarpCondition: formData.tarpCondition,
      securityNotes: formData.securityNotes,

      // Initial Surat Jalan info & Jadwal Kirim
      suratJalanNumber: formData.suratJalanNumber,
      suratJalanDate: formData.scheduledDeliveryDate || formData.gateInDate || getLocalDateStr(),
      scheduledDeliveryDate: formData.scheduledDeliveryDate || formData.gateInDate || getLocalDateStr(),
      suratJalanWeight: parsedSjWeight.kg,
      suratJalanVerified: false,
      ritCategory: matchedRit?.ritCategory,
      ritRemarks: matchedRit?.ritRemarks,

      grossWeight: 0,
      tareWeight: 0,
      nettoWeight: 0,
      nettoTons: 0,
      weightDifference: 0,
      shrinkagePercentage: 0,

      // Langsung masuk status TIMBANG_MASUK sesuai alur otomasi sistem
      status: 'TIMBANG_MASUK',
      syncedToGoogleSheet: false,
    };

    // Validasi Kelebihan Rit Kirim & Qty PO: minta konfirmasi eksplisit dari Tim Posko
    const submitQuotaCheck = evaluatePoQuotaStatus(selectedPo, schedules, transactions, {
      incomingWeightKg: parsedSjWeight.kg,
      incomingRitCount: 1,
      hasSelectedSchedule: Boolean(formData.scheduleId),
    });

    if (submitQuotaCheck.hasExcessAlert) {
      setPendingExcessConfirm({
        tx: newTransaction,
        check: submitQuotaCheck,
      });
      return;
    }

    finalizeCheckIn(newTransaction);
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-sm">
        <div>
          <h2 className="text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-amber-500" />
            {subTab === 'GATE_IN' ? 'REGISTRASI IN - GATE IN' : 'REGISTRASI OUT - GATE OUT'}
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Gerbang masuk & keluar: Pendataan kedatangan armada sesuai PO, penerbitan nomor antrean, dan penyelesaian checkout keluar beserta durasi operasional pabrik.
          </p>
        </div>

        {subTab === 'GATE_IN' && (
          <button
            type="button"
            onClick={() => {
              setFormData((prev) => ({
                ...prev,
                scheduleId: '',
                gateInDate: getLocalDateStr(),
                gateInTime: getLocalTimeStr(),
              }));
              setCheckInError(null);
              setIsCheckInOpen(true);
            }}
            className="flex items-center gap-1.5 px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs rounded-lg transition-colors shadow-sm whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Check-In Armada Tiba di Gerbang</span>
          </button>
        )}
      </div>

      {/* Sub-Tabs: Gate In vs Gate Out */}
      <div className="w-full overflow-x-auto scrollbar-none pb-1">
        <div className="inline-flex items-center gap-1 bg-slate-900 p-1 rounded-xl border border-slate-800 min-w-max text-xs">
          <button
            type="button"
            onClick={() => setSubTab('GATE_IN')}
            className={`flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
              subTab === 'GATE_IN'
                ? 'bg-amber-500 text-slate-950 shadow-sm'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>1. Gate In<span className="hidden sm:inline"> (Kedatangan Armada Baru)</span></span>
            <span className="px-1.5 py-0.2 rounded text-[10px] bg-slate-950/40 text-current font-mono-num">
              {pendingSchedules.length} Jadwal Siap
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('GATE_OUT')}
            className={`flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
              subTab === 'GATE_OUT'
                ? 'bg-amber-500 text-slate-950 shadow-sm'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Truck className="w-4 h-4" />
            <span>2. Gate Out<span className="hidden sm:inline"> (Pengeluaran & Penyelesaian Akhir)</span></span>
            {gateOutWaitingTrucks.length > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-500 text-white animate-pulse font-mono-num">
                {gateOutWaitingTrucks.length} Siap Keluar
              </span>
            )}
          </button>
        </div>
      </div>

      {/* ======================================================== */}
      {/* VIEW 1: GATE IN (MASUK GERBANG)                          */}
      {/* ======================================================== */}
      {subTab === 'GATE_IN' && (
        <div className="space-y-6">
          {/* NOTIFIKASI PERINGATAN POSKO: KELEBIHAN RIT KIRIM & QTY PO (> +5%) */}
          {poExcessAlerts.length > 0 && (
            <div className="bg-rose-50 border-2 border-rose-400 rounded-xl p-4 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-rose-200">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-rose-100 border border-rose-300 text-rose-700 animate-pulse shrink-0">
                    <BellRing className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-xs sm:text-sm font-black text-rose-900 uppercase tracking-wide">
                      Notifikasi Peringatan Posko — Melebihi Batas Rit Kirim / Toleransi Qty PO
                    </h3>
                    <p className="text-[11px] text-rose-800 font-medium">
                      Harap lakukan verifikasi dokumen PO & Surat Jalan sebelum mengizinkan armada masuk gerbang.
                    </p>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-bold font-mono-num shadow-2xs">
                  {poExcessAlerts.length} PO Melebihi Batas
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {poExcessAlerts.map((alert) => (
                  <div
                    key={alert.poId}
                    className="p-3 rounded-lg bg-white border border-rose-300 shadow-2xs space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono text-xs font-black text-rose-900 bg-rose-100 px-2 py-0.5 rounded border border-rose-300">
                          {alert.poNumber}
                        </span>
                        <span className="text-xs font-bold text-slate-900 truncate" title={alert.supplierName}>
                          {alert.supplierName}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        {alert.isExcessRit && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-rose-600 text-white font-mono-num">
                            +{alert.excessRitCount} RIT
                          </span>
                        )}
                        {(alert.isExcessQty || alert.isScheduledOverQty) && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-amber-600 text-white font-mono-num">
                            +{((alert.isExcessQty ? alert.excessOverToleranceKg : alert.scheduledExcessOverToleranceKg) / 1000).toFixed(2)} T &gt;+{alert.tolerancePct}%
                          </span>
                        )}
                      </div>
                    </div>

                    <ul className="space-y-0.5 text-[11px] text-rose-900 font-medium">
                      {alert.alertReasons.map((reason, idx) => (
                        <li key={idx} className="flex items-start gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                          <span>{reason}</span>
                        </li>
                      ))}
                    </ul>

                    <div className="pt-1 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-600 font-mono-num">
                      <span>
                        Rit Masuk: <strong className="text-slate-900">{alert.recordedRitCount}</strong> / {alert.registeredRitCount} Terdaftar
                      </span>
                      <span>
                        Qty Masuk+Proses: <strong className="text-slate-900">{alert.currentCommittedKg.toLocaleString('id-ID')} Kg</strong> / Maks +{alert.tolerancePct}%: {alert.maxAllowedWithToleranceKg.toLocaleString('id-ID')} Kg
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* NOTIFIKASI POSKO KATEGORI AMAN (+/- 5% TOLERANSI PO) */}
          {poWithinToleranceSafeAlerts.length > 0 && (
            <div className="bg-emerald-50/90 border border-emerald-300 rounded-xl p-4 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-emerald-200">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-emerald-100 border border-emerald-300 text-emerald-700 shrink-0">
                    <CheckCircle2 className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-xs sm:text-sm font-black text-emerald-950 uppercase tracking-wide">
                      Notifikasi Posko — Kategori Masih Dalam Batas Aman (Toleransi ±5%)
                    </h3>
                    <p className="text-[11px] text-emerald-800 font-medium">
                      Realisasi maupun estimasi pengiriman PO berikut masih berada dalam rentang toleransi kontrak ±5% sehingga dinyatakan aman untuk diproses masuk gerbang.
                    </p>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold font-mono-num shadow-2xs">
                  {poWithinToleranceSafeAlerts.length} PO Batas Aman
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {poWithinToleranceSafeAlerts.map((safeItem) => (
                  <div
                    key={safeItem.poId}
                    className="p-3 rounded-lg bg-white border border-emerald-300 shadow-2xs space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono text-xs font-black text-emerald-950 bg-emerald-100 px-2 py-0.5 rounded border border-emerald-300">
                          {safeItem.poNumber}
                        </span>
                        <span className="text-xs font-bold text-slate-900 truncate" title={safeItem.supplierName}>
                          {safeItem.supplierName}
                        </span>
                      </div>
                      <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-emerald-100 text-emerald-900 border border-emerald-300 font-mono-num whitespace-nowrap">
                        AMAN · {safeItem.safeToleranceVariancePct > 0 ? '+' : ''}
                        {safeItem.safeToleranceVariancePct.toFixed(2)}% (±{safeItem.tolerancePct}%)
                      </span>
                    </div>

                    <div className="flex items-start gap-1.5 text-[11px] text-emerald-900 font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <span>
                        Data aman — masuk kategori masih dalam batas toleransi ±{safeItem.tolerancePct}% dari Target PO (
                        {safeItem.targetQtyKg.toLocaleString('id-ID')} Kg · Rentang aman{' '}
                        {safeItem.minAllowedWithToleranceKg.toLocaleString('id-ID')} –{' '}
                        {safeItem.maxAllowedWithToleranceKg.toLocaleString('id-ID')} Kg).
                      </span>
                    </div>

                    <div className="pt-1 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-600 font-mono-num">
                      <span>
                        Rit Masuk: <strong className="text-slate-900">{safeItem.recordedRitCount}</strong> / {safeItem.registeredRitCount} Terdaftar
                      </span>
                      <span>
                        Qty Referensi: <strong className="text-emerald-800">{safeItem.safeToleranceReferenceKg.toLocaleString('id-ID')} Kg</strong> / Maks {safeItem.maxAllowedWithToleranceKg.toLocaleString('id-ID')} Kg
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Scheduled Trucks Ready for Gate-In */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
              <div>
                <h3 className="text-sm font-bold text-slate-900 tracking-wide uppercase flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-amber-500" />
                  INPUT REGISTRASI
                </h3>
                <p className="text-xs text-slate-600">
                  Data jadwal yang dibuat di sistem langsung masuk ke sini untuk diproses masuk gerbang oleh Security
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Filter Dropdown Daftar Nama Supplier */}
                <div className="relative flex items-center">
                  <Building2 className="w-3.5 h-3.5 text-amber-600 absolute left-2.5 pointer-events-none" />
                  <select
                    aria-label="Filter Daftar Nama Supplier"
                    value={supplierFilter}
                    onChange={(e) => setSupplierFilter(e.target.value)}
                    className="bg-white border border-slate-300 hover:border-amber-500 focus:border-amber-500 rounded-lg pl-8 pr-7 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none shadow-2xs cursor-pointer min-w-[220px] max-w-[320px]"
                  >
                    <option value="ALL">
                      Semua Supplier ({pendingSchedules.length} Jadwal)
                    </option>
                    {registeredSupplierOptions.map((supplierName) => (
                      <option key={supplierName} value={supplierName}>
                        {supplierName} ({supplierPendingCounts[supplierName] || 0} Jadwal)
                      </option>
                    ))}
                  </select>
                </div>

                {supplierFilter !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setSupplierFilter('ALL')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 transition-colors cursor-pointer"
                    title="Reset filter supplier"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Reset</span>
                  </button>
                )}

                <span className="text-xs font-mono-num font-bold text-amber-400 bg-slate-950 px-2.5 py-1.5 rounded border border-slate-800 whitespace-nowrap">
                  {supplierFilter === 'ALL'
                    ? `${pendingSchedules.length} Jadwal Menunggu`
                    : `${filteredPendingSchedules.length} / ${supplierPendingCounts[supplierFilter] || 0} Jadwal`}
                </span>
              </div>
            </div>

            {pendingSchedules.length === 0 ? (
              <div className="text-center py-6 text-slate-500 text-xs">
                Tidak ada jadwal kedatangan aktif yang menunggu masuk gerbang.
              </div>
            ) : filteredPendingSchedules.length === 0 ? (
              <div className="text-center py-6 text-slate-600 text-xs space-y-2">
                <p>
                  Tidak ada jadwal menunggu untuk supplier <strong className="text-slate-900">{supplierFilter}</strong>.
                </p>
                <button
                  type="button"
                  onClick={() => setSupplierFilter('ALL')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                >
                  Tampilkan Semua Supplier
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {filteredPendingSchedules.map((sch) => {
                  const ritDisplay = getScheduleRitLabel(sch, schedules);
                  const schEtaKey = extractEtaDateKey(sch.etaDateTime);
                  const isTodayEta = schEtaKey === todayDateKey;
                  const formattedEtaDate = schEtaKey
                    ? schEtaKey.split('-').reverse().join('/')
                    : sch.etaDateTime.includes('T')
                      ? sch.etaDateTime.split('T')[0]
                      : sch.etaDateTime;
                  const schPo = purchaseOrders.find((p) => p.id === sch.poId);
                  const schQuotaCheck = schPo
                    ? evaluatePoQuotaStatus(schPo, schedules, transactions, {
                        incomingWeightKg: Number(sch.estimatedTonnage || 0),
                        incomingRitCount: 1,
                        hasSelectedSchedule: true,
                      })
                    : null;

                  return (
                    <div
                      key={sch.id}
                      className={`p-3.5 rounded-lg border transition-colors flex flex-col justify-between ${
                        schQuotaCheck?.isExcessRit || schQuotaCheck?.isExcessQty
                          ? 'bg-slate-950/80 border-rose-400 ring-1 ring-rose-300'
                          : isTodayEta
                            ? 'bg-gradient-to-br from-amber-50 via-amber-100/80 to-amber-50 border-amber-400 ring-1 ring-amber-300/80 shadow-xs'
                            : 'bg-slate-950/80 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="space-y-1 mb-3">
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-mono text-xs font-bold text-amber-400">{sch.poNumber}</span>
                            {isTodayEta && (
                              <span className="px-1.5 py-0.5 rounded text-[9.5px] font-black uppercase tracking-wider bg-amber-500 text-slate-950 whitespace-nowrap">
                                Hari Ini
                              </span>
                            )}
                          </div>
                          <span
                            className={`text-[10px] font-mono px-1.5 py-0.5 rounded border truncate ${
                              isTodayEta
                                ? 'bg-white/90 text-amber-950 border-amber-400/90 font-semibold'
                                : 'bg-slate-900 text-slate-400 border-slate-800'
                            }`}
                          >
                            {sch.id}
                          </span>
                        </div>
                        <div className="text-xs font-semibold text-slate-900 truncate">{sch.supplierName}</div>
                        <div
                          className={`text-[11px] flex items-center gap-1 font-mono-num ${
                            isTodayEta ? 'text-amber-950 font-black' : 'text-slate-400'
                          }`}
                        >
                          <Calendar className={`w-3 h-3 ${isTodayEta ? 'text-amber-700' : 'text-amber-500'}`} />
                          <span>ETA: {formattedEtaDate}</span>
                        </div>
                        <div className="text-[11px] text-emerald-400 font-semibold font-mono-num">
                          Estimasi: {Number(sch.estimatedTonnage).toLocaleString('id-ID')} Kg ({sch.estimatedTruckCount || 1} Armada)
                        </div>
                        <div className="pt-0.5 flex flex-wrap items-center gap-1.5">
                          <span className="inline-block text-[11px] font-bold text-amber-900 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded">
                            {ritDisplay}
                          </span>
                          {schQuotaCheck?.isExcessRit && (
                            <span
                              className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-800 bg-rose-100 border border-rose-300 px-1.5 py-0.5 rounded font-mono-num"
                              title={`Rit proyeksi (${schQuotaCheck.projectedRitCount}) melebihi ${schQuotaCheck.registeredRitCount} rit terdaftar`}
                            >
                              <AlertTriangle className="w-3 h-3 text-rose-600 shrink-0" />
                              Lebih +{schQuotaCheck.excessRitCount} Rit
                            </span>
                          )}
                          {schQuotaCheck?.isExcessQty ? (
                            <span
                              className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-800 bg-rose-100 border border-rose-300 px-1.5 py-0.5 rounded font-mono-num"
                              title={`Total proyeksi (${schQuotaCheck.projectedTotalKg.toLocaleString('id-ID')} Kg) melebihi batas toleransi +${schQuotaCheck.tolerancePct}% (${schQuotaCheck.maxAllowedWithToleranceKg.toLocaleString('id-ID')} Kg)`}
                            >
                              <AlertTriangle className="w-3 h-3 text-rose-600 shrink-0" />
                              Lebih &gt;+{schQuotaCheck.tolerancePct}% (+{(schQuotaCheck.excessOverToleranceKg / 1000).toFixed(2)} T)
                            </span>
                          ) : schQuotaCheck?.isWithinToleranceSafe ? (
                            <span
                              className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-800 bg-emerald-100 border border-emerald-300 px-1.5 py-0.5 rounded font-mono-num"
                              title={`Total proyeksi masih dalam batas aman toleransi ±${schQuotaCheck.tolerancePct}% (${schQuotaCheck.minAllowedWithToleranceKg.toLocaleString('id-ID')} – ${schQuotaCheck.maxAllowedWithToleranceKg.toLocaleString('id-ID')} Kg)`}
                            >
                              <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                              Aman (±{schQuotaCheck.tolerancePct}%: {schQuotaCheck.qtyVariancePct > 0 ? '+' : ''}{schQuotaCheck.qtyVariancePct.toFixed(2)}%)
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenCheckInForSchedule(sch)}
                          className="flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs rounded-lg transition-colors shadow-sm cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5 shrink-0" />
                          <span>Check-In Armada Ini (Isi Nopol)</span>
                        </button>
                        {onUpdateSchedule && (
                          <button
                            type="button"
                            onClick={() => handleOpenEditSchedule(sch)}
                            className="p-1.5 bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-300 rounded-lg transition-colors shadow-2xs cursor-pointer shrink-0"
                            title="Edit Jadwal Registrasi"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {onDeleteSchedule && (
                          <button
                            type="button"
                            onClick={() => setDeletingSchedule(sch)}
                            className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-300 rounded-lg transition-colors shadow-2xs cursor-pointer shrink-0"
                            title="Hapus Jadwal Registrasi"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Recently Checked-In Trucks & Full Gate-In Registration History */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
              <div>
                <h3 className="text-sm font-bold text-slate-900 tracking-wide uppercase flex items-center gap-2">
                  <Scale className="w-4 h-4 text-blue-600" />
                  RIWAYAT REGISTRASI
                </h3>
                <p className="text-xs text-slate-600">
                  Antrean aktif ke Jembatan Timbang Masuk serta seluruh riwayat registrasi armada masuk gerbang (Gate In)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-mono-num font-bold text-blue-400 bg-slate-950 px-2.5 py-1 rounded border border-slate-800">
                  {inboundTrucks.length} Antrean Timbang Masuk
                </span>
                {isAnyGateInFilterActive && (
                  <span className="text-[11px] font-mono-num font-bold text-amber-800 bg-amber-50 border border-amber-300 px-2 py-0.5 rounded">
                    {filteredGateInTrucks.length} / {displayedGateInTrucks.length} Riwayat
                  </span>
                )}
                <div className="inline-flex items-center bg-slate-100 border border-slate-300 rounded-lg p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setGateInHistoryScope('TODAY')}
                    className={`px-2.5 py-1 rounded font-bold transition-colors cursor-pointer ${
                      gateInHistoryScope === 'TODAY'
                        ? 'bg-amber-500 text-slate-950 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Hari Ini ({todayGateInTrucks.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setGateInHistoryScope('ALL')}
                    className={`px-2.5 py-1 rounded font-bold transition-colors cursor-pointer ${
                      gateInHistoryScope === 'ALL'
                        ? 'bg-amber-500 text-slate-950 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Semua ({allGateInTrucks.length})
                  </button>
                </div>
              </div>
            </div>

            {/* Active Queue Cards waiting at Inbound Weighbridge (only shown when active trucks exist) */}
            {inboundTrucks.length > 0 && (
              <div className="space-y-2.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-blue-700 flex items-center gap-1.5">
                  <Truck className="w-3.5 h-3.5" />
                  <span>Sedang Antre di Timbang Masuk ({inboundTrucks.length} Armada)</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {inboundTrucks.map((tx) => {
                    const duration = calculateDuration(tx.gateInTime);
                    return (
                      <div
                        key={tx.id}
                        className="bg-slate-950/80 border border-slate-800 rounded-xl p-4 flex flex-col justify-between hover:border-slate-700 transition-colors"
                      >
                        <div>
                          <div className="flex items-center justify-between mb-2">
                            <span className="font-mono text-base font-black text-amber-400">{tx.vehiclePlate}</span>
                            <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-blue-500/10 text-blue-300 border border-blue-500/30">
                              Timbang Masuk
                            </span>
                          </div>

                          <div className="text-xs text-slate-300 space-y-1 mb-3">
                            <div>Driver: <strong className="text-slate-900">{tx.driverName}</strong></div>
                            <div>PO: <span className="font-mono text-amber-300">{tx.poNumber}</span> · <span className="text-slate-600">{tx.supplierName}</span></div>
                            <div>
                              Surat Jalan: <span className="font-mono text-slate-300">{tx.suratJalanNumber || '-'}</span>{' '}
                              ({tx.suratJalanWeight > 0 ? `${(tx.suratJalanWeight / 1000).toFixed(2)} Ton` : '-'})
                            </div>
                            <div className="text-[11px] text-slate-400 flex items-center gap-1 font-mono-num pt-1 border-t border-slate-900">
                              <Calendar className="w-3 h-3 text-amber-500" />
                              <span>{new Date(tx.gateInTime).toLocaleDateString('id-ID')}</span>
                              <span className="text-slate-600">·</span>
                              <Clock className="w-3 h-3 text-slate-500" />
                              <span>{new Date(tx.gateInTime).toLocaleTimeString('id-ID')} WIB</span>
                              <span className="text-slate-600">·</span>
                              <span className="text-amber-400 font-semibold">{duration.text}</span>
                            </div>
                          </div>
                        </div>

                        <div className="pt-3 border-t border-slate-800 flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setTimelineModalTx(tx)}
                            className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
                          >
                            <Clock className="w-3.5 h-3.5 text-amber-400" />
                            <span>Timeline</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => onAdvanceToWeighIn(tx.id)}
                            className="flex items-center gap-1 px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs rounded-lg transition-colors cursor-pointer"
                          >
                            <span>Buka Timbang Masuk</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Full Gate-In Registration History Table */}
            {allGateInTrucks.length === 0 ? (
              <div className="text-center py-8 text-slate-500">
                <ShieldCheck className="w-10 h-10 mx-auto mb-2 text-slate-600" />
                <p className="text-sm">Belum ada riwayat registrasi armada masuk gerbang (Gate In).</p>
                <p className="text-xs text-slate-500 mt-1">Gunakan tombol "Check-In Armada" di atas untuk mendata truk baru.</p>
              </div>
            ) : displayedGateInTrucks.length === 0 ? (
              <div className="text-center py-6 text-xs text-slate-600">
                Belum ada registrasi armada masuk gerbang pada hari ini. Pilih{' '}
                <button
                  type="button"
                  onClick={() => setGateInHistoryScope('ALL')}
                  className="font-bold text-amber-800 underline cursor-pointer"
                >
                  Semua ({allGateInTrucks.length})
                </button>{' '}
                untuk melihat seluruh riwayat registrasi.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950 text-slate-400 font-semibold uppercase text-[11px] border-b border-slate-800">
                    <tr>
                      <th className="py-2.5 px-3">Tanggal</th>
                      <th className="py-2.5 px-3">Jam Masuk</th>
                      <th className="py-2.5 px-3">Nopol</th>
                      <th className="py-2.5 px-3">Driver &amp; Angkutan</th>
                      <th className="py-2.5 px-3">PO &amp; Supplier</th>
                      <th className="py-2.5 px-3">Surat Jalan</th>
                      <th className="py-2.5 px-3">Petugas</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3 text-right">Aksi</th>
                    </tr>
                    {/* Baris Pencarian Per Kolom Header */}
                    <tr className="bg-slate-50 border-t border-slate-200">
                      <th className="px-2 py-2 font-normal normal-case">
                        <div className="relative flex items-center">
                          <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                          <input
                            type="text"
                            value={giColDate}
                            onChange={(e) => setGiColDate(e.target.value)}
                            placeholder="Cari Tanggal..."
                            className="w-full min-w-[100px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                          />
                          {giColDate && (
                            <button
                              type="button"
                              onClick={() => setGiColDate('')}
                              className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                              title="Hapus filter tanggal"
                            >
                              ×
                            </button>
                          )}
                        </div>
                      </th>
                      <th className="px-2 py-2 font-normal normal-case">
                        <div className="relative flex items-center">
                          <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                          <input
                            type="text"
                            value={giColTime}
                            onChange={(e) => setGiColTime(e.target.value)}
                            placeholder="Cari Jam..."
                            className="w-full min-w-[90px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                          />
                          {giColTime && (
                            <button
                              type="button"
                              onClick={() => setGiColTime('')}
                              className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                              title="Hapus filter jam"
                            >
                              ×
                            </button>
                          )}
                        </div>
                      </th>
                      <th className="px-2 py-2 font-normal normal-case">
                        <div className="relative flex items-center">
                          <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                          <input
                            type="text"
                            value={giColPlate}
                            onChange={(e) => setGiColPlate(e.target.value)}
                            placeholder="Cari Nopol..."
                            className="w-full min-w-[100px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                          />
                          {giColPlate && (
                            <button
                              type="button"
                              onClick={() => setGiColPlate('')}
                              className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                              title="Hapus filter nopol"
                            >
                              ×
                            </button>
                          )}
                        </div>
                      </th>
                      <th className="px-2 py-2 font-normal normal-case">
                        <div className="relative flex items-center">
                          <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                          <input
                            type="text"
                            value={giColDriver}
                            onChange={(e) => setGiColDriver(e.target.value)}
                            placeholder="Cari Driver..."
                            className="w-full min-w-[100px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                          />
                          {giColDriver && (
                            <button
                              type="button"
                              onClick={() => setGiColDriver('')}
                              className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                              title="Hapus filter driver"
                            >
                              ×
                            </button>
                          )}
                        </div>
                      </th>
                      <th className="px-2 py-2 font-normal normal-case">
                        <div className="relative flex items-center">
                          <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                          <input
                            type="text"
                            value={giColPoSupplier}
                            onChange={(e) => setGiColPoSupplier(e.target.value)}
                            placeholder="Cari PO / Supplier..."
                            className="w-full min-w-[130px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                          />
                          {giColPoSupplier && (
                            <button
                              type="button"
                              onClick={() => setGiColPoSupplier('')}
                              className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                              title="Hapus filter PO & Supplier"
                            >
                              ×
                            </button>
                          )}
                        </div>
                      </th>
                      <th className="px-2 py-2 font-normal normal-case">
                        <div className="relative flex items-center">
                          <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                          <input
                            type="text"
                            value={giColSj}
                            onChange={(e) => setGiColSj(e.target.value)}
                            placeholder="Cari No. SJ..."
                            className="w-full min-w-[100px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                          />
                          {giColSj && (
                            <button
                              type="button"
                              onClick={() => setGiColSj('')}
                              className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                              title="Hapus filter surat jalan"
                            >
                              ×
                            </button>
                          )}
                        </div>
                      </th>
                      <th className="px-2 py-2 font-normal normal-case">
                        <div className="relative flex items-center">
                          <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                          <input
                            type="text"
                            value={giColOfficer}
                            onChange={(e) => setGiColOfficer(e.target.value)}
                            placeholder="Cari Petugas..."
                            className="w-full min-w-[95px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                          />
                          {giColOfficer && (
                            <button
                              type="button"
                              onClick={() => setGiColOfficer('')}
                              className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                              title="Hapus filter petugas"
                            >
                              ×
                            </button>
                          )}
                        </div>
                      </th>
                      <th className="px-2 py-2 font-normal normal-case">
                        <select
                          value={giColStatus}
                          onChange={(e) => setGiColStatus(e.target.value)}
                          className="w-full min-w-[115px] px-2 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs cursor-pointer"
                        >
                          <option value="">Semua Status</option>
                          <option value="TIMBANG_MASUK">Timbang Masuk</option>
                          <option value="BONGKAR">Proses Bongkar</option>
                          <option value="TIMBANG_KELUAR">Timbang Keluar</option>
                          <option value="GATE_OUT">Menunggu Gate Out</option>
                          <option value="COMPLETED">Selesai (Keluar)</option>
                          <option value="REJECTED">Ditolak / Retur</option>
                        </select>
                      </th>
                      <th className="px-2 py-2 text-right font-normal normal-case">
                        {isAnyGateInFilterActive ? (
                          <button
                            type="button"
                            onClick={handleResetGateInFilters}
                            className="inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-300 rounded shadow-2xs transition-colors cursor-pointer whitespace-nowrap"
                            title="Reset semua filter pencarian"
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
                  <tbody className="divide-y divide-slate-800 text-slate-300 font-mono-num">
                    {filteredGateInTrucks.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="py-6 px-3 text-center font-sans text-xs text-slate-500 space-y-2">
                          <div>Tidak ada data riwayat registrasi yang sesuai dengan filter pencarian.</div>
                          {isAnyGateInFilterActive && (
                            <button
                              type="button"
                              onClick={handleResetGateInFilters}
                              className="inline-flex items-center gap-1 px-3 py-1 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                            >
                              Reset Semua Filter
                            </button>
                          )}
                        </td>
                      </tr>
                    ) : (
                      paginatedGateInTrucks.map((tx) => {
                        const statusMeta = getGateInStatusMeta(tx.status);
                        return (
                          <tr key={tx.id} className="hover:bg-slate-800/40 transition-colors">
                            <td className="py-2.5 px-3 text-slate-300 font-mono whitespace-nowrap">
                              <span className="flex items-center gap-1">
                                <Calendar className="w-3 h-3 text-amber-500" />
                                {new Date(tx.gateInTime).toLocaleDateString('id-ID')}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-slate-300 whitespace-nowrap">
                              {new Date(tx.gateInTime).toLocaleTimeString('id-ID')} WIB
                            </td>
                            <td className="py-2.5 px-3 font-bold text-amber-400 whitespace-nowrap">
                              {tx.vehiclePlate}
                            </td>
                            <td className="py-2.5 px-3 font-sans">
                              <div className="font-semibold text-slate-900">{tx.driverName}</div>
                              {tx.transporterName && (
                                <div className="text-[10px] text-slate-500">{tx.transporterName}</div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 font-sans max-w-[200px]">
                              <div className="font-mono text-[10px] font-bold text-amber-700">{tx.poNumber}</div>
                              <div className="truncate text-slate-700">{tx.supplierName}</div>
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <div className="font-mono font-semibold text-slate-800">{tx.suratJalanNumber || '-'}</div>
                              <div className="text-[10px] text-emerald-700 font-bold">
                                {Number(tx.suratJalanWeight || 0) > 0
                                  ? `${Number(tx.suratJalanWeight).toLocaleString('id-ID')} Kg (${(Number(tx.suratJalanWeight) / 1000).toFixed(2)} T)`
                                  : '-'}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 font-sans text-slate-700 whitespace-nowrap">
                              {tx.securityOfficer || '-'}
                            </td>
                            <td className="py-2.5 px-3 font-sans whitespace-nowrap">
                              <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold border ${statusMeta.cls}`}>
                                {statusMeta.label}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right space-x-1 font-sans whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => setTimelineModalTx(tx)}
                                className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-semibold rounded border border-slate-700 cursor-pointer"
                                title="Lihat Timeline Durasi Lengkap"
                              >
                                Timeline
                              </button>
                              {tx.status === 'TIMBANG_MASUK' && (
                                <button
                                  type="button"
                                  onClick={() => onAdvanceToWeighIn(tx.id)}
                                  className="px-2 py-1 bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold rounded cursor-pointer"
                                  title="Buka Timbang Masuk"
                                >
                                  Timbang
                                </button>
                              )}
                              {onOpenTicket && tx.status === 'COMPLETED' && (
                                <button
                                  type="button"
                                  onClick={() => onOpenTicket(tx)}
                                  className="px-2 py-1 bg-amber-500 hover:bg-amber-600 text-slate-950 text-[11px] font-bold rounded cursor-pointer"
                                  title="Cetak Dokumen Berita Acara In Out"
                                >
                                  Tiket
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* Pagination Bar (10 Data per Halaman) */}
            {filteredGateInTrucks.length > 0 && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-200 text-xs">
                <div className="text-slate-600 font-mono-num">
                  Menampilkan{' '}
                  <strong className="text-slate-900 font-bold">
                    {gateInStartIdx + 1}–{gateInEndIdx}
                  </strong>{' '}
                  dari{' '}
                  <strong className="text-slate-900 font-bold">
                    {filteredGateInTrucks.length}
                  </strong>{' '}
                  Riwayat Registrasi
                  <span className="text-slate-400 mx-1.5">·</span>
                  <span>
                    Halaman <strong className="text-slate-900 font-bold">{safeGateInPage}</strong> / {totalGateInPages}
                  </span>
                </div>

                {totalGateInPages > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={safeGateInPage <= 1}
                      onClick={() => setGateInPage((p) => Math.max(1, p - 1))}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                        safeGateInPage <= 1
                          ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                          : 'bg-white hover:bg-slate-100 text-slate-800 border-slate-300 cursor-pointer shadow-2xs'
                      }`}
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span>Sebelumnya</span>
                    </button>

                    <div className="flex items-center gap-1">
                      {gateInPageNumbers.map((pageItem, idx) =>
                        pageItem === 'ellipsis' ? (
                          <span
                            key={`gi-ellipsis-${idx}`}
                            className="px-1.5 text-xs text-slate-500 select-none"
                          >
                            …
                          </span>
                        ) : (
                          <button
                            key={pageItem}
                            type="button"
                            onClick={() => setGateInPage(pageItem)}
                            className={`min-w-[32px] h-8 px-2 rounded-lg text-xs font-mono-num font-bold border transition-colors cursor-pointer ${
                              pageItem === safeGateInPage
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
                      disabled={safeGateInPage >= totalGateInPages}
                      onClick={() => setGateInPage((p) => Math.min(totalGateInPages, p + 1))}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                        safeGateInPage >= totalGateInPages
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
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* VIEW 2: GATE OUT (PENGELUARAN & PENYELESAIAN AKHIR)      */}
      {/* ======================================================== */}
      {subTab === 'GATE_OUT' && (
        <div className="space-y-6">
          {/* Waiting for Gate Out Exit */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div>
                <h3 className="text-sm font-bold text-slate-900 tracking-wide uppercase flex items-center gap-2">
                  <Truck className="w-4 h-4 text-emerald-600" />
                  Tahap Akhir: Armada Selesai Timbang Keluar (Menunggu Pengeluaran Gerbang)
                </h3>
                <p className="text-xs text-slate-600">
                  Data berat netto telah selesai dihitung. Lakukan verifikasi checkout untuk pengeluaran data nopol kendaraan bahwa proses operasional telah selesai.
                </p>
              </div>
              <span className="text-xs font-mono-num font-bold text-emerald-400 bg-slate-950 px-2.5 py-1 rounded border border-slate-800">
                {gateOutWaitingTrucks.length} Truk Siap Checkout
              </span>
            </div>

            {gateOutWaitingTrucks.length === 0 ? (
              <div className="text-center py-10 text-slate-500">
                <Truck className="w-10 h-10 mx-auto mb-2 text-slate-600" />
                <p className="text-sm font-semibold text-slate-300">Tidak ada armada yang menunggu checkout keluar saat ini.</p>
                <p className="text-xs text-slate-500 mt-1">Armada yang telah menimbang tare (kosong) di Jembatan Timbang Keluar akan otomatis muncul di sini.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {gateOutWaitingTrucks.map((tx) => {
                  const duration = calculateDuration(tx.gateInTime, tx.weighOutTime);
                  return (
                    <div
                      key={tx.id}
                      className="bg-slate-950/90 border border-emerald-500/30 rounded-xl p-5 flex flex-col justify-between hover:border-emerald-500/60 transition-all shadow-sm"
                    >
                      <div>
                        {/* Header card */}
                        <div className="flex items-start justify-between pb-3 border-b border-slate-800 mb-3">
                          <div>
                            <span className="font-mono text-xl font-black text-amber-400 block tracking-wider">
                              {tx.vehiclePlate}
                            </span>
                            <span className="text-xs text-slate-600">
                              Driver: <strong className="text-slate-900">{tx.driverName}</strong> · {tx.transporterName}
                            </span>
                          </div>
                          <span className="px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                            NETTO: {(tx.nettoTons || 0).toFixed(2)} Ton
                          </span>
                        </div>

                        {/* Weight Summary */}
                        <div className="grid grid-cols-3 gap-2 bg-slate-900/80 p-2.5 rounded-lg border border-slate-800 font-mono-num text-xs mb-3">
                          <div>
                            <span className="text-slate-500 block text-[10px]">Gross (Isi):</span>
                            <strong className="text-slate-200">{(tx.grossWeight / 1000).toFixed(2)} T</strong>
                          </div>
                          <div>
                            <span className="text-slate-500 block text-[10px]">Tare (Kosong):</span>
                            <strong className="text-slate-200">{(tx.tareWeight / 1000).toFixed(2)} T</strong>
                          </div>
                          <div>
                            <span className="text-slate-500 block text-[10px]">Netto Bersih:</span>
                            <strong className="text-emerald-400 font-bold">{(tx.nettoTons || 0).toFixed(2)} T</strong>
                          </div>
                        </div>

                        {/* Duration Banner */}
                        <div className="p-3 bg-amber-500/10 rounded-lg border border-amber-500/20 text-xs mb-3 space-y-1">
                          <div className="flex items-center justify-between text-amber-300 font-semibold">
                            <span className="flex items-center gap-1.5">
                              <Clock className="w-3.5 h-3.5" />
                              Durasi Waktu di Pabrik (Gate In s.d Sekarang):
                            </span>
                            <span className="font-mono-num font-bold text-sm text-slate-900">
                              {duration.text}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono-num flex justify-between">
                            <span>Masuk Gerbang: {new Date(tx.gateInTime).toLocaleTimeString('id-ID')} WIB</span>
                            <span>Timbang Keluar: {tx.weighOutTime ? new Date(tx.weighOutTime).toLocaleTimeString('id-ID') : '-'} WIB</span>
                          </div>
                        </div>
                      </div>

                      {/* Tanggal & Jam Keluar Gerbang (Gate Out) */}
                      {(() => {
                        const refTimeIso = tx.weighOutTime || tx.gateInTime;
                        const refDateObj = refTimeIso ? new Date(refTimeIso) : new Date();
                        const defaultGateOutDate = !Number.isNaN(refDateObj.getTime())
                          ? getLocalDateStr(refDateObj)
                          : getLocalDateStr();
                        const currentGateOutDate = gateOutDates[tx.id] ?? defaultGateOutDate;
                        const currentGateOutTime = gateOutTimes[tx.id] ?? getLocalTimeStr();
                        return (
                          <div className="mb-3 pt-2 border-t border-slate-800 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-bold text-amber-400 uppercase flex items-center gap-1">
                                <Clock className="w-3.5 h-3.5" />
                                Waktu Keluar Gerbang (Gate Out)
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  const now = new Date();
                                  setGateOutDates((prev) => ({ ...prev, [tx.id]: getLocalDateStr(now) }));
                                  setGateOutTimes((prev) => ({ ...prev, [tx.id]: getLocalTimeStr(now) }));
                                }}
                                className="text-[10px] font-semibold text-amber-600 hover:text-amber-700 hover:underline cursor-pointer"
                              >
                                Gunakan Waktu Saat Ini
                              </button>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              <div>
                                <label className="text-[10px] font-bold text-slate-600 mb-1 flex items-center gap-1">
                                  <Calendar className="w-3 h-3 text-amber-500" />
                                  Tanggal Keluar *
                                </label>
                                <input
                                  type="date"
                                  value={currentGateOutDate}
                                  onChange={(e) =>
                                    setGateOutDates((prev) => ({ ...prev, [tx.id]: e.target.value }))
                                  }
                                  className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 font-mono-num font-semibold focus:outline-none focus:border-amber-500"
                                  style={{ colorScheme: 'light' }}
                                />
                              </div>
                              <div>
                                <label className="text-[10px] font-bold text-slate-600 mb-1 flex items-center gap-1">
                                  <Clock className="w-3 h-3 text-amber-500" />
                                  Jam Keluar (WIB) *
                                </label>
                                <input
                                  type="time"
                                  value={currentGateOutTime}
                                  onChange={(e) =>
                                    setGateOutTimes((prev) => ({ ...prev, [tx.id]: e.target.value }))
                                  }
                                  className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 font-mono-num font-semibold focus:outline-none focus:border-amber-500"
                                  style={{ colorScheme: 'light' }}
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })()}

                      {/* Required Operator Input before Gate Out */}
                      <div className="mb-3 pt-2 border-t border-slate-800">
                        <label className="text-[11px] font-bold text-slate-800 mb-1 flex items-center justify-between">
                          <span>NAMA OPERATOR (POSKO GATE OUT) <span className="text-rose-600">*</span></span>
                          {!(gateOutOperators[tx.id] || '').trim() && (
                            <span className="text-[10px] font-medium text-amber-700">Wajib diisi</span>
                          )}
                        </label>
                        <input
                          type="text"
                          data-gateout-operator={tx.id}
                          placeholder="Ketik nama operator / petugas posko (wajib diisi)..."
                          value={gateOutOperators[tx.id] ?? ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setGateOutOperators((prev) => ({ ...prev, [tx.id]: val }));
                            if (gateOutOperatorErrors[tx.id] && val.trim()) {
                              setGateOutOperatorErrors((prev) => ({ ...prev, [tx.id]: false }));
                            }
                          }}
                          className={`w-full bg-white border rounded-lg px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:outline-none transition-colors ${
                            gateOutOperatorErrors[tx.id]
                              ? 'border-rose-500 ring-2 ring-rose-500/30 bg-rose-50'
                              : !(gateOutOperators[tx.id] || '').trim()
                                ? 'border-amber-500/80 focus:border-amber-500'
                                : 'border-slate-300 focus:border-emerald-500'
                          }`}
                        />
                        {gateOutOperatorErrors[tx.id] && (
                          <p className="text-[11px] text-rose-700 font-medium mt-1 flex items-center gap-1">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            <span>Nama operator posko wajib diisi sebelum Checkout Gerbang.</span>
                          </p>
                        )}
                        <div className="mt-2.5">
                          <label className="text-[11px] font-bold text-slate-700 mb-1 block">
                            CATATAN POSKO GATE OUT <span className="text-slate-500 font-normal">(Opsional)</span>
                          </label>
                          <input
                            type="text"
                            placeholder="Tambahkan catatan pemeriksaan keluar gerbang bila ada..."
                            value={gateOutNotesMap[tx.id] ?? ''}
                            onChange={(e) => {
                              const val = e.target.value;
                              setGateOutNotesMap((prev) => ({ ...prev, [tx.id]: val }));
                            }}
                            className="w-full bg-white border border-slate-300 focus:border-emerald-500 rounded-lg px-3 py-1.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none transition-colors"
                          />
                        </div>
                      </div>

                      {/* Actions */}
                      <div className="pt-3 border-t border-slate-800 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setTimelineModalTx(tx)}
                          className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5"
                        >
                          <Clock className="w-3.5 h-3.5 text-amber-400" />
                          <span>Lihat Timeline Durasi</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            const operatorName = (gateOutOperators[tx.id] || '').trim();
                            if (!operatorName) {
                              setGateOutOperatorErrors((prev) => ({ ...prev, [tx.id]: true }));
                              const inputEl = document.querySelector<HTMLInputElement>(
                                `input[data-gateout-operator="${tx.id}"]`
                              );
                              inputEl?.focus();
                              return;
                            }
                            const refTimeIso = tx.weighOutTime || tx.gateInTime;
                            const refDateObj = refTimeIso ? new Date(refTimeIso) : new Date();
                            const fallbackDate = !Number.isNaN(refDateObj.getTime())
                              ? getLocalDateStr(refDateObj)
                              : getLocalDateStr();
                            const chosenDate = gateOutDates[tx.id] ?? fallbackDate;
                            const chosenTime = gateOutTimes[tx.id] ?? getLocalTimeStr();
                            const dateObj = new Date();
                            const [y, m, d] = chosenDate.split('-').map(Number);
                            const [hh, mm] = chosenTime.split(':').map(Number);
                            if (y && m && d) {
                              dateObj.setFullYear(y, m - 1, d);
                            }
                            if (!Number.isNaN(hh) && !Number.isNaN(mm)) {
                              dateObj.setHours(hh, mm, dateObj.getSeconds(), 0);
                            }

                            if (onCompleteGateOut) {
                              const noteVal = (gateOutNotesMap[tx.id] || '').trim();
                              onCompleteGateOut(tx.id, operatorName, dateObj.toISOString(), noteVal || undefined);
                            }
                            setGateOutOperators((prev) => {
                              const next = { ...prev };
                              delete next[tx.id];
                              return next;
                            });
                            setGateOutOperatorErrors((prev) => {
                              const next = { ...prev };
                              delete next[tx.id];
                              return next;
                            });
                            setGateOutDates((prev) => {
                              const next = { ...prev };
                              delete next[tx.id];
                              return next;
                            });
                            setGateOutTimes((prev) => {
                              const next = { ...prev };
                              delete next[tx.id];
                              return next;
                            });
                            setGateOutNotesMap((prev) => {
                              const next = { ...prev };
                              delete next[tx.id];
                              return next;
                            });
                          }}
                          className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black text-xs rounded-lg transition-all shadow-sm flex items-center gap-1.5 cursor-pointer"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Checkout Gerbang (Proses Selesai)</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* History of Completed Trucks with Today/All toggle */}
          {completedTrucks.length > 0 && (
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800">
                <span className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  {historyScope === 'TODAY'
                    ? 'Riwayat Armada Selesai & Keluar Gerbang (Hari Ini)'
                    : 'Riwayat Armada Selesai & Keluar Gerbang (Semua Data)'}
                </span>
                <div className="flex items-center gap-2">
                  {isAnyHistFilterActive && (
                    <span className="text-[11px] font-mono-num font-bold text-amber-800 bg-amber-50 border border-amber-300 px-2 py-0.5 rounded">
                      {filteredCompletedTrucks.length} / {displayedCompletedTrucks.length} Data
                    </span>
                  )}
                  <div className="inline-flex items-center bg-slate-100 border border-slate-300 rounded-lg p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setHistoryScope('TODAY')}
                      className={`px-2.5 py-1 rounded font-bold transition-colors cursor-pointer ${
                        historyScope === 'TODAY'
                          ? 'bg-amber-500 text-slate-950 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Hari Ini ({completedTodayTrucks.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setHistoryScope('ALL')}
                      className={`px-2.5 py-1 rounded font-bold transition-colors cursor-pointer ${
                        historyScope === 'ALL'
                          ? 'bg-amber-500 text-slate-950 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Semua ({completedTrucks.length})
                    </button>
                  </div>
                </div>
              </div>

              {displayedCompletedTrucks.length === 0 ? (
                <div className="text-center py-6 text-xs text-slate-600">
                  Belum ada armada selesai keluar gerbang pada hari ini. Pilih <strong>Semua ({completedTrucks.length})</strong> untuk melihat riwayat sebelumnya.
                </div>
              ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950 text-slate-400 font-semibold uppercase text-[11px] border-b border-slate-800">
                    <tr>
                      <th className="py-2.5 px-3">Tanggal</th>
                      <th className="py-2.5 px-3 text-center whitespace-nowrap">Week</th>
                      <th className="py-2.5 px-3">Nopol</th>
                      <th className="py-2.5 px-3">Driver</th>
                      <th className="py-2.5 px-3 text-center whitespace-nowrap">Ritase</th>
                      <th className="py-2.5 px-3">PO &amp; Supplier</th>
                      <th className="py-2.5 px-3">Netto Final</th>
                      <th className="py-2.5 px-3">Masuk Gerbang</th>
                      <th className="py-2.5 px-3">Keluar Gerbang</th>
                      <th className="py-2.5 px-3">Total Durasi</th>
                      <th className="py-2.5 px-3 text-right">Aksi</th>
                    </tr>
                    {/* Baris Pencarian Per Kolom Header */}
                    <tr className="bg-slate-50 border-t border-slate-200">
                      <th className="px-2 py-2 font-normal normal-case">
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
                      <th className="px-2 py-2 font-normal normal-case">
                        <div className="relative flex items-center">
                          <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                          <input
                            type="text"
                            value={histColWeek}
                            onChange={(e) => setHistColWeek(e.target.value)}
                            placeholder="Cari Week..."
                            className="w-full min-w-[90px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                          />
                          {histColWeek && (
                            <button
                              type="button"
                              onClick={() => setHistColWeek('')}
                              className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                              title="Hapus filter week"
                            >
                              ×
                            </button>
                          )}
                        </div>
                      </th>
                      <th className="px-2 py-2 font-normal normal-case">
                        <div className="relative flex items-center">
                          <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                          <input
                            type="text"
                            value={histColPlate}
                            onChange={(e) => setHistColPlate(e.target.value)}
                            placeholder="Cari Nopol..."
                            className="w-full min-w-[100px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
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
                      <th className="px-2 py-2 font-normal normal-case">
                        <div className="relative flex items-center">
                          <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                          <input
                            type="text"
                            value={histColDriver}
                            onChange={(e) => setHistColDriver(e.target.value)}
                            placeholder="Cari Driver..."
                            className="w-full min-w-[95px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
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
                      <th className="px-2 py-2 font-normal normal-case">
                        <div className="relative flex items-center">
                          <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                          <input
                            type="text"
                            value={histColRitase}
                            onChange={(e) => setHistColRitase(e.target.value)}
                            placeholder="Cari Rit..."
                            className="w-full min-w-[85px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                          />
                          {histColRitase && (
                            <button
                              type="button"
                              onClick={() => setHistColRitase('')}
                              className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                              title="Hapus filter ritase"
                            >
                              ×
                            </button>
                          )}
                        </div>
                      </th>
                      <th className="px-2 py-2 font-normal normal-case">
                        <div className="relative flex items-center">
                          <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                          <input
                            type="text"
                            value={histColPoSupplier}
                            onChange={(e) => setHistColPoSupplier(e.target.value)}
                            placeholder="Cari PO / Supplier..."
                            className="w-full min-w-[130px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                          />
                          {histColPoSupplier && (
                            <button
                              type="button"
                              onClick={() => setHistColPoSupplier('')}
                              className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                              title="Hapus filter PO & Supplier"
                            >
                              ×
                            </button>
                          )}
                        </div>
                      </th>
                      <th className="px-2 py-2 font-normal normal-case">
                        <div className="relative flex items-center">
                          <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                          <input
                            type="text"
                            value={histColNetto}
                            onChange={(e) => setHistColNetto(e.target.value)}
                            placeholder="Cari Netto..."
                            className="w-full min-w-[95px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                          />
                          {histColNetto && (
                            <button
                              type="button"
                              onClick={() => setHistColNetto('')}
                              className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                              title="Hapus filter netto"
                            >
                              ×
                            </button>
                          )}
                        </div>
                      </th>
                      <th className="px-2 py-2 font-normal normal-case">
                        <div className="relative flex items-center">
                          <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                          <input
                            type="text"
                            value={histColGateIn}
                            onChange={(e) => setHistColGateIn(e.target.value)}
                            placeholder="Cari Jam In..."
                            className="w-full min-w-[95px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                          />
                          {histColGateIn && (
                            <button
                              type="button"
                              onClick={() => setHistColGateIn('')}
                              className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                              title="Hapus filter jam masuk"
                            >
                              ×
                            </button>
                          )}
                        </div>
                      </th>
                      <th className="px-2 py-2 font-normal normal-case">
                        <div className="relative flex items-center">
                          <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                          <input
                            type="text"
                            value={histColGateOut}
                            onChange={(e) => setHistColGateOut(e.target.value)}
                            placeholder="Cari Jam Out..."
                            className="w-full min-w-[95px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                          />
                          {histColGateOut && (
                            <button
                              type="button"
                              onClick={() => setHistColGateOut('')}
                              className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                              title="Hapus filter jam keluar"
                            >
                              ×
                            </button>
                          )}
                        </div>
                      </th>
                      <th className="px-2 py-2 font-normal normal-case">
                        <div className="relative flex items-center">
                          <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                          <input
                            type="text"
                            value={histColDuration}
                            onChange={(e) => setHistColDuration(e.target.value)}
                            placeholder="Cari Durasi..."
                            className="w-full min-w-[100px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                          />
                          {histColDuration && (
                            <button
                              type="button"
                              onClick={() => setHistColDuration('')}
                              className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                              title="Hapus filter durasi"
                            >
                              ×
                            </button>
                          )}
                        </div>
                      </th>
                      <th className="px-2 py-2 text-right font-normal normal-case">
                        {isAnyHistFilterActive ? (
                          <button
                            type="button"
                            onClick={handleResetHistFilters}
                            className="inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-300 rounded shadow-2xs transition-colors cursor-pointer whitespace-nowrap"
                            title="Reset semua filter pencarian"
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
                  <tbody className="divide-y divide-slate-800 text-slate-300 font-mono-num">
                    {filteredCompletedTrucks.length === 0 ? (
                      <tr>
                        <td colSpan={11} className="py-6 px-3 text-center font-sans text-xs text-slate-500 space-y-2">
                          <div>Tidak ada data riwayat armada yang sesuai dengan filter pencarian.</div>
                          {isAnyHistFilterActive && (
                            <button
                              type="button"
                              onClick={handleResetHistFilters}
                              className="inline-flex items-center gap-1 px-3 py-1 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                            >
                              Reset Semua Filter
                            </button>
                          )}
                        </td>
                      </tr>
                    ) : (
                    paginatedCompletedTrucks.map((tx) => {
                      const dur = calculateDuration(tx.gateInTime, tx.gateOutTime);
                      const wkInfo = getHistWeekMeta(tx.gateInTime || tx.suratJalanDate);
                      const ritInfo = resolveTransactionRitInfo(tx, transactions, schedules);
                      const ritBadgeClass =
                        ritInfo.ritNumber === 1
                          ? 'bg-amber-50 text-amber-900 border-amber-300'
                          : ritInfo.ritNumber === 2
                            ? 'bg-sky-50 text-sky-900 border-sky-300'
                            : 'bg-indigo-50 text-indigo-900 border-indigo-300';
                      return (
                        <tr key={tx.id} className="hover:bg-slate-800/40 transition-colors">
                          <td className="py-2.5 px-3 text-slate-300 font-mono whitespace-nowrap">
                            <span className="flex items-center gap-1">
                              <Calendar className="w-3 h-3 text-amber-500" />
                              {new Date(tx.gateInTime).toLocaleDateString('id-ID')}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-mono-num text-center whitespace-nowrap">
                            {wkInfo ? (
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
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-bold text-amber-400 whitespace-nowrap">{tx.vehiclePlate}</td>
                          <td className="py-2.5 px-3 font-sans text-slate-200">{tx.driverName}</td>
                          <td className="py-2.5 px-3 text-center whitespace-nowrap">
                            <span
                              className={`inline-block px-2 py-0.5 text-[11px] font-bold rounded border font-mono-num ${ritBadgeClass}`}
                              title={ritInfo.ritRemarks}
                            >
                              {ritInfo.ritCategory}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-sans text-slate-400 max-w-[200px]">
                            <div className="font-mono text-[10px] font-bold text-amber-700">{tx.poNumber}</div>
                            <div className="truncate">{tx.supplierName}</div>
                          </td>
                          <td className="py-2.5 px-3 text-emerald-400 font-bold whitespace-nowrap">{(tx.nettoTons || 0).toFixed(2)} Ton</td>
                          <td className="py-2.5 px-3 text-slate-400 whitespace-nowrap">{new Date(tx.gateInTime).toLocaleTimeString('id-ID')}</td>
                          <td className="py-2.5 px-3 text-slate-300 whitespace-nowrap">{tx.gateOutTime ? new Date(tx.gateOutTime).toLocaleTimeString('id-ID') : '-'}</td>
                          <td className="py-2.5 px-3 font-bold text-slate-900 whitespace-nowrap">
                            <span className="px-2 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/20 text-[11px]">
                              {dur.text}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right space-x-1 font-sans whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setTimelineModalTx(tx)}
                              className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-semibold rounded border border-slate-700 cursor-pointer"
                              title="Lihat Timeline Durasi Lengkap"
                            >
                              Timeline
                            </button>
                            {onOpenTicket && (
                              <button
                                type="button"
                                onClick={() => onOpenTicket(tx)}
                                className="px-2 py-1 bg-amber-500 hover:bg-amber-600 text-slate-950 text-[11px] font-bold rounded cursor-pointer"
                                title="Cetak Tiket Timbang BAPB"
                              >
                                Tiket
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                    )}
                  </tbody>
                </table>
              </div>
              )}

              {/* Pagination Bar (10 Data per Halaman) */}
              {filteredCompletedTrucks.length > 0 && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-200 text-xs">
                  <div className="text-slate-600 font-mono-num">
                    Menampilkan{' '}
                    <strong className="text-slate-900 font-bold">
                      {gateOutStartIdx + 1}–{gateOutEndIdx}
                    </strong>{' '}
                    dari{' '}
                    <strong className="text-slate-900 font-bold">
                      {filteredCompletedTrucks.length}
                    </strong>{' '}
                    Riwayat Gate Out
                    <span className="text-slate-400 mx-1.5">·</span>
                    <span>
                      Halaman <strong className="text-slate-900 font-bold">{safeGateOutPage}</strong> / {totalGateOutPages}
                    </span>
                  </div>

                  {totalGateOutPages > 1 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={safeGateOutPage <= 1}
                        onClick={() => setGateOutPage((p) => Math.max(1, p - 1))}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                          safeGateOutPage <= 1
                            ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                            : 'bg-white hover:bg-slate-100 text-slate-800 border-slate-300 cursor-pointer shadow-2xs'
                        }`}
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        <span>Sebelumnya</span>
                      </button>

                      <div className="flex items-center gap-1">
                        {gateOutPageNumbers.map((pageItem, idx) =>
                          pageItem === 'ellipsis' ? (
                            <span
                              key={`go-ellipsis-${idx}`}
                              className="px-1.5 text-xs text-slate-500 select-none"
                            >
                              …
                            </span>
                          ) : (
                            <button
                              key={pageItem}
                              type="button"
                              onClick={() => setGateOutPage(pageItem)}
                              className={`min-w-[32px] h-8 px-2 rounded-lg text-xs font-mono-num font-bold border transition-colors cursor-pointer ${
                                pageItem === safeGateOutPage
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
                        disabled={safeGateOutPage >= totalGateOutPages}
                        onClick={() => setGateOutPage((p) => Math.min(totalGateOutPages, p + 1))}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                          safeGateOutPage >= totalGateOutPages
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
            </div>
          )}
        </div>
      )}

      {/* Check-In Modal Form */}
      {isCheckInOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto">
          <div
            role="dialog"
            aria-modal="true"
            className="bg-slate-900 border border-slate-800 rounded-2xl max-w-2xl w-full p-4 sm:p-6 shadow-2xl my-4 sm:my-8 max-h-[90vh] overflow-y-auto text-slate-900"
          >
            <div className="flex justify-between items-center pb-3 border-b border-slate-800 mb-4 gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex flex-wrap items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-amber-500 shrink-0" />
                  {selectedSchedule && selectedScheduleRitLabel ? (
                    <>
                      <span>{selectedScheduleRitLabel}</span>
                      <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300">
                        {selectedSchedule.poNumber} · {selectedSchedule.id}
                      </span>
                    </>
                  ) : (
                    <span>Formulir Gate In Pos Security (Pencatatan Nopol & Kedatangan)</span>
                  )}
                </h3>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  {selectedSchedule
                    ? `Formulir Gate In Pos Security (${selectedSchedule.supplierName}) — Setelah disubmit, Nopol langsung otomatis masuk ke Jembatan Timbang Masuk.`
                    : 'Setelah data disubmit, Nopol armada langsung otomatis masuk ke sistem Jembatan Timbang Masuk.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsCheckInOpen(false)}
                className="text-slate-500 hover:text-slate-900 p-1 rounded-lg hover:bg-slate-100 transition-colors shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCheckInSubmit} className="space-y-4">
              {checkInError && (
                <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl text-xs font-semibold text-rose-900 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{checkInError}</span>
                </div>
              )}
              {/* Optional Schedule Picker */}
              {pendingSchedules.length > 0 && (
                <div className="p-3 bg-slate-950 rounded-xl border border-slate-800 space-y-1.5">
                  <label className="block text-xs font-semibold text-amber-400">
                    Pilih Dari Jadwal Pengiriman Terdaftar (Sesuai PO):
                  </label>
                  <select
                    value={formData.scheduleId}
                    onChange={(e) => handleSelectSchedule(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                  >
                    <option value="">-- Check-In Mandiri / Tanpa Jadwal Terdaftar --</option>
                    {pendingSchedules.map((sch) => (
                      <option key={sch.id} value={sch.id}>
                        [{sch.id}] {getScheduleRitLabel(sch, schedules)} · PO: {sch.poNumber} — {sch.supplierName} (ETA: {sch.etaDateTime.includes('T') ? sch.etaDateTime.split('T')[0] : sch.etaDateTime} · {Number(sch.estimatedTonnage).toLocaleString('id-ID')} Kg)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* PO Selection */}
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Purchase Order (PO) Terkait *
                </label>
                <select
                  required
                  value={formData.poId}
                  onChange={(e) => {
                    const nextPoId = e.target.value;
                    const currentSch = schedules.find((s) => s.id === formData.scheduleId);
                    setFormData({
                      ...formData,
                      poId: nextPoId,
                      scheduleId: currentSch && currentSch.poId === nextPoId ? formData.scheduleId : '',
                    });
                  }}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                >
                  {activePos.length === 0 ? (
                    <option value="">(Belum ada PO aktif — Silakan buat PO baru terlebih dahulu)</option>
                  ) : (
                    <>
                      <option value="">-- Pilih Purchase Order --</option>
                      {activePos.map((po) => (
                        <option key={po.id} value={po.id}>
                          {po.poNumber} — {po.supplierName} (Sisa Kuota: {(po.targetTonnage - po.receivedTonnage).toLocaleString('id-ID')} Kg)
                        </option>
                      ))}
                    </>
                  )}
                </select>
              </div>

              {/* REAL-TIME NOTIFIKASI PENGECEKAN RIT KIRIM & QTY PO SAAT CHECK-IN POSKO */}
              {activeFormQuotaCheck && (
                activeFormQuotaCheck.hasExcessAlert ? (
                  <div className="p-3.5 rounded-xl bg-rose-50 border-2 border-rose-400 space-y-2.5 shadow-xs">
                    <div className="flex items-start gap-2.5">
                      <div className="p-1.5 rounded-lg bg-rose-600 text-white shrink-0 mt-0.5">
                        <BellRing className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-black text-rose-900 uppercase tracking-wide">
                          Peringatan Posko — Terdeteksi Kelebihan Rit Kirim / Qty PO!
                        </div>
                        <p className="text-[11px] text-rose-800 mt-0.5">
                          Supplier <strong>{activeFormQuotaCheck.supplierName}</strong> (PO{' '}
                          <strong className="font-mono">{activeFormQuotaCheck.poNumber}</strong>) melebihi batas yang terdaftar di sistem:
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                      {/* Status Rit Kirim */}
                      <div
                        className={`p-2.5 rounded-lg border ${
                          activeFormQuotaCheck.isExcessRit || activeFormQuotaCheck.isUnscheduledRit
                            ? 'bg-white border-rose-300'
                            : 'bg-white/70 border-slate-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 mb-0.5">
                          <span className="text-[10px] font-bold uppercase text-slate-600">Status Jumlah Rit Kirim</span>
                          {activeFormQuotaCheck.isExcessRit ? (
                            <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-extrabold font-mono-num">
                              +{activeFormQuotaCheck.excessRitCount} RIT LEBIH
                            </span>
                          ) : activeFormQuotaCheck.isUnscheduledRit ? (
                            <span className="px-1.5 py-0.5 rounded bg-amber-600 text-white text-[10px] font-extrabold">
                              DI LUAR JADWAL
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-bold">
                              Aman
                            </span>
                          )}
                        </div>
                        <div className="font-mono-num font-bold text-slate-900">
                          Rit Proyeksi: {activeFormQuotaCheck.projectedRitCount} Rit{' '}
                          <span className="text-slate-500 font-normal">
                            / {activeFormQuotaCheck.registeredRitCount} Terdaftar
                          </span>
                        </div>
                      </div>

                      {/* Status Qty PO */}
                      <div
                        className={`p-2.5 rounded-lg border ${
                          activeFormQuotaCheck.isExcessQty
                            ? 'bg-white border-rose-300'
                            : 'bg-white/70 border-slate-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 mb-0.5">
                          <span className="text-[10px] font-bold uppercase text-slate-600">Status Qty PO Supplier</span>
                          {activeFormQuotaCheck.isExcessQty ? (
                            <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-extrabold font-mono-num">
                              +{(activeFormQuotaCheck.excessOverToleranceKg / 1000).toFixed(2)} T (&gt;+{activeFormQuotaCheck.tolerancePct}%)
                            </span>
                          ) : activeFormQuotaCheck.isWithinQtyTolerance ? (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-bold font-mono-num">
                              Aman (±{activeFormQuotaCheck.tolerancePct}%)
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-bold">
                              Aman
                            </span>
                          )}
                        </div>
                        <div className="font-mono-num font-bold text-slate-900">
                          {activeFormQuotaCheck.projectedTotalKg.toLocaleString('id-ID')} Kg{' '}
                          <span className="text-slate-500 font-normal">
                            / {activeFormQuotaCheck.targetQtyKg.toLocaleString('id-ID')} Kg
                          </span>
                        </div>
                        {activeFormQuotaCheck.isExcessQty && (
                          <div className="text-[10px] font-bold text-rose-700 font-mono-num mt-0.5">
                            Melebihi toleransi +{activeFormQuotaCheck.tolerancePct}% sebesar +
                            {activeFormQuotaCheck.excessOverToleranceKg.toLocaleString('id-ID')} Kg (Maks:{' '}
                            {activeFormQuotaCheck.maxAllowedWithToleranceKg.toLocaleString('id-ID')} Kg)
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="text-[10px] text-rose-900 bg-rose-100/70 rounded-lg px-2.5 py-1.5 font-mono-num flex flex-wrap items-center justify-between gap-1 border border-rose-200">
                      <span>
                        Diterima: <strong>{activeFormQuotaCheck.completedReceivedKg.toLocaleString('id-ID')} Kg</strong> · Proses Pabrik:{' '}
                        <strong>{activeFormQuotaCheck.inProcessQtyKg.toLocaleString('id-ID')} Kg</strong> · SJ Input:{' '}
                        <strong>{activeFormQuotaCheck.incomingQtyKg.toLocaleString('id-ID')} Kg</strong>
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="px-3 py-2.5 rounded-xl bg-emerald-50 border border-emerald-300 flex flex-wrap items-center justify-between gap-2 text-[11px] text-emerald-900">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span>
                          {activeFormQuotaCheck.isWithinToleranceSafe
                            ? `Data Aman — Masih Dalam Batas Toleransi ±${activeFormQuotaCheck.tolerancePct}%`
                            : 'Cek Kuota PO & Rit Kirim Aman'}
                        </span>
                      </span>
                      {activeFormQuotaCheck.isWithinToleranceSafe && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 border border-emerald-300 text-emerald-900 text-[10px] font-bold font-mono-num">
                          {activeFormQuotaCheck.qtyVariancePct > 0 ? '+' : ''}
                          {activeFormQuotaCheck.qtyVariancePct.toFixed(2)}% vs Target PO
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 font-mono-num text-[11px]">
                      <span>
                        Rit: <strong>{activeFormQuotaCheck.projectedRitCount}</strong>/{activeFormQuotaCheck.registeredRitCount} Terdaftar
                      </span>
                      <span>
                        Qty Proyeksi: <strong>{activeFormQuotaCheck.projectedTotalKg.toLocaleString('id-ID')}</strong> / {activeFormQuotaCheck.targetQtyKg.toLocaleString('id-ID')} Kg
                        {activeFormQuotaCheck.maxAllowedWithToleranceKg > 0 && (
                          <span className="text-emerald-700">
                            {' '}(Maks +{activeFormQuotaCheck.tolerancePct}%: {activeFormQuotaCheck.maxAllowedWithToleranceKg.toLocaleString('id-ID')} Kg)
                          </span>
                        )}
                      </span>
                    </div>
                  </div>
                )
              )}

              {/* Tanggal & Jam Kedatangan serta Jadwal Pengiriman */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-start">
                <div>
                  <label className="text-xs font-bold text-amber-400 mb-1 flex items-center gap-1.5 sm:min-h-[32px]">
                    <Calendar className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span>Tanggal Masuk Gerbang (Check-In) *</span>
                  </label>
                  <div className="relative flex items-center">
                    <button
                      type="button"
                      onClick={(e) => {
                        const input = e.currentTarget.parentElement?.querySelector('input[type="date"]') as HTMLInputElement | null;
                        try {
                          input?.showPicker?.();
                        } catch {
                          input?.focus();
                        }
                      }}
                      className="absolute left-2.5 text-amber-600 hover:text-amber-700 p-0.5 hover:bg-amber-50 rounded transition-transform hover:scale-110 active:scale-95 cursor-pointer z-10"
                      title="Klik untuk membuka kalender sistem"
                    >
                      <Calendar className="w-3.5 h-3.5" />
                    </button>
                    <input
                      type="date"
                      required
                      value={formData.gateInDate}
                      onChange={(e) => setFormData({ ...formData, gateInDate: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg pl-8 pr-2.5 py-2 text-xs text-white focus:outline-none focus:border-amber-500 font-mono-num font-semibold"
                      style={{ colorScheme: 'light' }}
                    />
                  </div>
                  <span className="text-[10px] text-slate-500 mt-0.5 block">Tanggal fisik armada tiba di Pos Security</span>
                </div>

                <div>
                  <label className="text-xs font-bold text-amber-400 mb-1 flex items-center gap-1.5 sm:min-h-[32px]">
                    <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span>Jam Masuk Gerbang (WIB) *</span>
                  </label>
                  <div className="relative flex items-center">
                    <button
                      type="button"
                      onClick={(e) => {
                        const input = e.currentTarget.parentElement?.querySelector('input[type="time"]') as HTMLInputElement | null;
                        try {
                          input?.showPicker?.();
                        } catch {
                          input?.focus();
                        }
                      }}
                      className="absolute left-2.5 text-amber-600 hover:text-amber-700 p-0.5 hover:bg-amber-50 rounded transition-transform hover:scale-110 active:scale-95 cursor-pointer z-10"
                      title="Klik untuk memilih jam dari sistem"
                    >
                      <Clock className="w-3.5 h-3.5" />
                    </button>
                    <input
                      type="time"
                      required
                      value={formData.gateInTime}
                      onChange={(e) => setFormData({ ...formData, gateInTime: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg pl-8 pr-2.5 py-2 text-xs text-white focus:outline-none focus:border-amber-500 font-mono-num font-semibold"
                      style={{ colorScheme: 'light' }}
                    />
                  </div>
                  <span className="text-[10px] text-slate-500 mt-0.5 block">Ketik jam manual atau klik ikon jam sistem</span>
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-300 mb-1 flex items-center gap-1.5 sm:min-h-[32px]">
                    <Calendar className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span>Tanggal Jadwal Pengiriman Sistem *</span>
                  </label>
                  <div className="relative flex items-center">
                    <button
                      type="button"
                      onClick={(e) => {
                        const input = e.currentTarget.parentElement?.querySelector('input[type="date"]') as HTMLInputElement | null;
                        try {
                          input?.showPicker?.();
                        } catch {
                          input?.focus();
                        }
                      }}
                      className="absolute left-2.5 text-sky-600 hover:text-sky-700 p-0.5 hover:bg-sky-50 rounded transition-transform hover:scale-110 active:scale-95 cursor-pointer z-10"
                      title="Klik untuk membuka kalender sistem"
                    >
                      <Calendar className="w-3.5 h-3.5" />
                    </button>
                    <input
                      type="date"
                      required
                      value={formData.scheduledDeliveryDate}
                      onChange={(e) => setFormData({ ...formData, scheduledDeliveryDate: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg pl-8 pr-2.5 py-2 text-xs text-white focus:outline-none focus:border-amber-500 font-mono-num"
                      style={{ colorScheme: 'light' }}
                    />
                  </div>
                  <span className="text-[10px] text-slate-500 mt-0.5 block">Diambil dari sistem jadwal kirim (ETA estimasi tiba)</span>
                </div>
              </div>

              {/* Truck & Driver Info */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-amber-400 mb-1">
                    Nomor Polisi (Nopol) / Plat Truk *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Contoh: B 9281 UIX / BG 8821 BA"
                    value={formData.vehiclePlate}
                    onChange={(e) => setFormData({ ...formData, vehiclePlate: e.target.value })}
                    className="w-full bg-slate-950 border-2 border-amber-500/60 rounded-lg px-3 py-2 text-sm text-white font-mono font-bold uppercase focus:outline-none focus:border-amber-400"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Nama Driver / Pengemudi *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Contoh: Joko Susanto"
                    value={formData.driverName}
                    onChange={(e) => setFormData({ ...formData, driverName: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Perusahaan Angkutan / Transporter
                  </label>
                  <input
                    type="text"
                    value={formData.transporterName}
                    onChange={(e) => setFormData({ ...formData, transporterName: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    No Telepon Driver (WhatsApp)
                  </label>
                  <input
                    type="text"
                    placeholder="Contoh: 08123456789"
                    value={formData.driverPhone}
                    onChange={(e) => setFormData({ ...formData, driverPhone: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500 font-mono-num"
                  />
                </div>
              </div>

              {/* Physical & SJ Checks */}
              <div className="p-3.5 bg-slate-950 rounded-xl border border-slate-800 space-y-3">
                <h4 className="text-xs font-bold text-amber-400 uppercase">
                  Pemeriksaan Fisik Keamanan & Surat Jalan Gerbang
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-900 mb-1">
                      Kondisi Terpal Penutup Bak
                    </label>
                    <select
                      value={formData.tarpCondition}
                      onChange={(e) => setFormData({ ...formData, tarpCondition: e.target.value as any })}
                      className="w-full bg-slate-900 border border-slate-700 rounded px-3 py-1.5 text-xs text-white"
                    >
                      <option value="BAIK_RAPAT">Baik, Rapat, Tidak Ada Bocor</option>
                      <option value="RUSAK_ROBEK">Ada Robekan / Kurang Rapat</option>
                      <option value="TANPA_TERPAL">Tanpa Terpal (Peringatan Khusus)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-900 mb-1">
                      Nomor Surat Jalan Fisik (SJ Asal) *
                    </label>
                    <input
                      type="text"
                      required
                      value={formData.suratJalanNumber}
                      onChange={(e) => setFormData({ ...formData, suratJalanNumber: e.target.value })}
                      className="w-full bg-slate-900 border border-slate-700 rounded px-3 py-1.5 text-xs text-white font-mono-num"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-900 mb-1">
                      Berat Muatan di Surat Jalan (kg) *
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      required
                      placeholder="Isi berat (Kg), 0, atau -"
                      value={formData.suratJalanWeightKg}
                      onChange={(e) => {
                        const raw = e.target.value.trim();
                        if (raw === '' || raw === '-') {
                          setFormData({ ...formData, suratJalanWeightKg: raw });
                          return;
                        }
                        let cleaned = raw.replace(/[^0-9.]/g, '');
                        const parts = cleaned.split('.');
                        if (parts.length > 2) {
                          cleaned = `${parts[0]}.${parts.slice(1).join('')}`;
                        }
                        if (cleaned.length > 1 && cleaned.startsWith('0') && !cleaned.startsWith('0.')) {
                          cleaned = cleaned.replace(/^0+/, '') || '0';
                        }
                        setFormData({ ...formData, suratJalanWeightKg: cleaned });
                      }}
                      className={`w-full bg-slate-900 border rounded px-3 py-1.5 text-xs text-white font-mono-num placeholder:text-slate-600 focus:outline-none ${
                        activeFormQuotaCheck?.isExcessQty
                          ? 'border-rose-500 ring-2 ring-rose-500/30 focus:border-rose-500'
                          : 'border-slate-700 focus:border-amber-500'
                      }`}
                    />
                    <p className="text-[10px] text-slate-500 mt-1">
                      Bisa diisi angka berat (Kg), angka <span className="font-mono font-semibold text-slate-700">0</span>, atau tanda <span className="font-mono font-semibold text-slate-700">-</span> jika berat SJ belum tercantum.
                    </p>
                    {activeFormQuotaCheck?.isExcessQty && (
                      <p className="text-[10px] font-bold text-rose-700 mt-1 flex items-center gap-1 font-mono-num">
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        <span>Melebihi sisa Qty PO sebesar +{activeFormQuotaCheck.excessQtyKg.toLocaleString('id-ID')} Kg</span>
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-900 mb-1">
                      Nama Petugas Pos Security *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Ketik nama petugas security..."
                      value={formData.securityOfficer}
                      onChange={(e) => setFormData({ ...formData, securityOfficer: e.target.value })}
                      className="w-full bg-slate-900 border border-slate-700 rounded px-3 py-1.5 text-xs text-white placeholder:text-slate-600 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-900 mb-1">
                    Catatan Pos Security
                  </label>
                  <input
                    type="text"
                    value={formData.securityNotes}
                    onChange={(e) => setFormData({ ...formData, securityNotes: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded px-3 py-1.5 text-xs text-white"
                  />
                </div>
              </div>

              {/* Submit Action */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-4 border-t border-slate-800">
                {activeFormQuotaCheck?.hasExcessAlert ? (
                  <span className="text-[11px] text-rose-700 font-bold flex items-center gap-1.5">
                    <AlertOctagon className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>Kelebihan Rit / Qty PO terdeteksi — konfirmasi Posko diperlukan saat Submit</span>
                  </span>
                ) : (
                  <span className="text-[11px] text-emerald-400 font-medium flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Nopol akan langsung otomatis aktif di Jembatan Timbang Masuk
                  </span>
                )}

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPendingExcessConfirm(null);
                      setIsCheckInOpen(false);
                    }}
                    className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className={`px-5 py-2 font-bold text-xs rounded-lg transition-colors shadow-sm flex items-center gap-1.5 cursor-pointer ${
                      activeFormQuotaCheck?.hasExcessAlert
                        ? 'bg-rose-600 hover:bg-rose-700 text-white'
                        : 'bg-amber-500 hover:bg-amber-600 text-slate-950'
                    }`}
                  >
                    <span>{activeFormQuotaCheck?.hasExcessAlert ? 'SUBMIT (DENGAN PERINGATAN)' : 'SUBMIT'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Posko Saat Terdeteksi Kelebihan Rit Kirim / Qty PO */}
      {pendingExcessConfirm && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4"
          onClick={() => setPendingExcessConfirm(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="excess-po-confirm-title"
            className="w-full max-w-lg rounded-2xl bg-white border-2 border-rose-400 shadow-2xl overflow-hidden text-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-rose-50 border-b border-rose-200 flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-xl bg-rose-600 text-white shrink-0">
                  <AlertOctagon className="w-5 h-5" />
                </div>
                <div>
                  <h3 id="excess-po-confirm-title" className="text-sm font-black text-rose-950 uppercase tracking-wide">
                    Konfirmasi Peringatan Posko: Kelebihan Rit / Qty PO
                  </h3>
                  <p className="text-xs text-rose-800 mt-0.5">
                    Armada <strong className="font-mono">{pendingExcessConfirm.tx.vehiclePlate}</strong> ({pendingExcessConfirm.tx.driverName}) melebihi batas terdaftar pada PO ini.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingExcessConfirm(null)}
                className="p-1 text-rose-700 hover:text-rose-950 hover:bg-rose-100 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Nomor PO:</span>
                  <strong className="font-mono text-amber-800">{pendingExcessConfirm.check.poNumber}</strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Nama Supplier:</span>
                  <strong className="text-slate-900 text-right">{pendingExcessConfirm.check.supplierName}</strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Nopol / Surat Jalan:</span>
                  <strong className="font-mono text-slate-900">
                    {pendingExcessConfirm.tx.vehiclePlate} · {pendingExcessConfirm.tx.suratJalanNumber} ({pendingExcessConfirm.tx.suratJalanWeight.toLocaleString('id-ID')} Kg)
                  </strong>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-300 space-y-2">
                <div className="text-[11px] font-black text-rose-900 uppercase">Detail Kelebihan Terdeteksi:</div>
                <ul className="space-y-1.5 text-xs text-rose-950 font-semibold">
                  {pendingExcessConfirm.check.alertReasons.map((reason, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <span>{reason}</span>
                    </li>
                  ))}
                </ul>
                <div className="pt-2 border-t border-rose-200 text-[11px] text-rose-800 font-mono-num space-y-0.5">
                  <div>
                    Ritase: <strong>{pendingExcessConfirm.check.projectedRitCount} Rit</strong> (Terdaftar: {pendingExcessConfirm.check.registeredRitCount} Rit)
                  </div>
                  <div>
                    Total Proyeksi Qty: <strong>{pendingExcessConfirm.check.projectedTotalKg.toLocaleString('id-ID')} Kg</strong> (Target PO: {pendingExcessConfirm.check.targetQtyKg.toLocaleString('id-ID')} Kg · Maks Toleransi +{pendingExcessConfirm.check.tolerancePct}%: {pendingExcessConfirm.check.maxAllowedWithToleranceKg.toLocaleString('id-ID')} Kg)
                  </div>
                </div>
              </div>

              <p className="text-[11px] text-slate-600 leading-relaxed">
                Pastikan Tim Posko telah mengonfirmasi kelebihan pengiriman ini kepada tim Procurement / PIC Pengadaan sebelum meloloskan armada masuk gerbang. Catatan peringatan akan otomatis direkam pada data Gate In.
              </p>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingExcessConfirm(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-bold transition-colors cursor-pointer"
              >
                Batal & Cek Ulang Dokumen
              </button>
              <button
                type="button"
                onClick={() => {
                  const summaryTag = `[PERINGATAN POSKO: ${pendingExcessConfirm.check.alertReasons.join('; ')}]`;
                  const existingNote = (pendingExcessConfirm.tx.securityNotes || '').trim();
                  const mergedNote = existingNote
                    ? existingNote.includes('PERINGATAN POSKO')
                      ? existingNote
                      : `${existingNote} | ${summaryTag}`
                    : summaryTag;
                  finalizeCheckIn({
                    ...pendingExcessConfirm.tx,
                    securityNotes: mergedNote,
                  });
                }}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>Tetap Catat Gate In (Konfirmasi Posko)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Transaction Timeline Modal */}
      {timelineModalTx && (
        <TransactionTimelineModal
          transaction={timelineModalTx}
          onClose={() => setTimelineModalTx(null)}
        />
      )}

      {/* Modal Edit Jadwal Registrasi */}
      {editingSchedule && onUpdateSchedule && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto"
          onClick={() => setEditingSchedule(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-reg-schedule-title"
            className="w-full max-w-2xl rounded-2xl bg-white border border-slate-300 shadow-2xl overflow-hidden text-slate-900 my-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-sky-50/70">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-sky-100 border border-sky-200 flex items-center justify-center text-sky-700 shrink-0">
                  <Pencil className="w-4 h-4" />
                </div>
                <div>
                  <h3 id="edit-reg-schedule-title" className="text-sm sm:text-base font-bold text-slate-900">
                    Edit Jadwal Registrasi
                  </h3>
                  <p className="text-xs text-slate-600 font-mono-num">
                    ID: {editingSchedule.id} · PO: {editingSchedule.poNumber} ({editingSchedule.supplierName})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingSchedule(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 transition-colors cursor-pointer"
                title="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditSchedule} className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1.5">
                    Tanggal Estimasi Tiba (ETA) <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={editScheduleForm.etaDate}
                    onChange={(e) => {
                      setEditScheduleForm((prev) => ({ ...prev, etaDate: e.target.value }));
                      if (editScheduleError) setEditScheduleError(null);
                    }}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs text-slate-900 font-mono-num font-semibold focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500"
                    style={{ colorScheme: 'light' }}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1.5">
                    Status Kedatangan
                  </label>
                  <select
                    value={editScheduleForm.status}
                    onChange={(e) =>
                      setEditScheduleForm((prev) => ({
                        ...prev,
                        status: e.target.value as ArrivalSchedule['status'],
                      }))
                    }
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs text-slate-900 font-semibold focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500 cursor-pointer"
                  >
                    <option value="SCHEDULED">Terjadwal (Scheduled)</option>
                    <option value="ON_WAY">On Progress (ON_WAY)</option>
                    <option value="OVERDUE">Lewat Jadwal (Overdue)</option>
                    <option value="CANCELLED">Dibatalkan (Cancelled)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1.5">
                    Estimasi Berat Muatan (Kg) <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={editScheduleForm.estimatedTonnage}
                    onChange={(e) => {
                      setEditScheduleForm((prev) => ({ ...prev, estimatedTonnage: e.target.value }));
                      if (editScheduleError) setEditScheduleError(null);
                    }}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs text-slate-900 font-mono-num font-semibold focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500"
                  />
                  <span className="text-[11px] text-slate-500 mt-1 block font-mono-num">
                    Setara {((Number(editScheduleForm.estimatedTonnage) || 0) / 1000).toFixed(2)} Ton
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1.5">
                    Estimasi Rit / Armada
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={editScheduleForm.estimatedTruckCount}
                    onChange={(e) =>
                      setEditScheduleForm((prev) => ({ ...prev, estimatedTruckCount: e.target.value }))
                    }
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs text-slate-900 font-mono-num font-semibold focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1.5">
                  Keterangan / Catatan RIT
                </label>
                <input
                  type="text"
                  value={editScheduleForm.remarks}
                  onChange={(e) =>
                    setEditScheduleForm((prev) => ({ ...prev, remarks: e.target.value }))
                  }
                  placeholder="Contoh: PENGIRIMAN BATUBARA RIT KE-1"
                  className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs text-slate-900 font-medium focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500"
                />
              </div>

              {editScheduleError && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-300 text-rose-800 text-xs font-medium flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{editScheduleError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setEditingSchedule(null)}
                  className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-amber-500 hover:bg-amber-600 text-slate-950 transition-colors shadow-xs cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Simpan Perubahan</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Hapus Jadwal Registrasi */}
      {deletingSchedule && onDeleteSchedule && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
          onClick={() => setDeletingSchedule(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-reg-schedule-title"
            className="w-full max-w-md rounded-2xl bg-white border border-slate-300 shadow-2xl overflow-hidden text-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-rose-50/80">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-rose-100 border border-rose-200 flex items-center justify-center text-rose-700 shrink-0">
                  <Trash2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 id="delete-reg-schedule-title" className="text-sm font-bold text-slate-900">
                    Hapus Jadwal Registrasi?
                  </h3>
                  <p className="text-xs text-slate-600">
                    Data jadwal ini akan dihapus dari antrean registrasi
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDeletingSchedule(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 transition-colors cursor-pointer"
                title="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">ID Jadwal:</span>
                  <strong className="font-mono font-bold text-slate-900">{deletingSchedule.id}</strong>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Nomor PO:</span>
                  <strong className="font-mono font-bold text-amber-800">{deletingSchedule.poNumber}</strong>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Supplier:</span>
                  <strong className="text-slate-900 text-right">{deletingSchedule.supplierName}</strong>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">ETA / Estimasi:</span>
                  <strong className="font-mono font-bold text-emerald-700">
                    {(deletingSchedule.etaDateTime.includes('T')
                      ? deletingSchedule.etaDateTime.split('T')[0]
                      : deletingSchedule.etaDateTime)}{' '}
                    · {Number(deletingSchedule.estimatedTonnage).toLocaleString('id-ID')} Kg
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 shrink-0">Keterangan:</span>
                  <strong className="text-slate-800 text-right">
                    {getScheduleRitLabel(deletingSchedule, schedules)}
                  </strong>
                </div>
              </div>

              <div className="rounded-lg border border-rose-200 bg-rose-50/80 p-3 text-rose-900 leading-relaxed">
                Jadwal ini akan dihapus permanen dari daftar <strong>Input Registrasi</strong> dan <strong>Jadwal Kedatangan</strong>. Kuota estimasi pada PO akan otomatis tersedia kembali.
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-200 bg-slate-50">
              <button
                type="button"
                onClick={() => setDeletingSchedule(null)}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  const targetId = deletingSchedule.id;
                  setDeletingSchedule(null);
                  if (formData.scheduleId === targetId) {
                    setFormData((prev) => ({ ...prev, scheduleId: '' }));
                  }
                  onDeleteSchedule(targetId);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white transition-colors shadow-xs cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Ya, Hapus Jadwal</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
