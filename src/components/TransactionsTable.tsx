import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  FileText, 
  Search, 
  Download, 
  FileDown,
  Printer, 
  CheckCircle2, 
  Clock, 
  Filter, 
  ArrowRight,
  TrendingDown,
  TrendingUp,
  FileSpreadsheet,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Pencil,
  Calendar,
  X,
  Save,
  AlertTriangle,
  Building2
} from 'lucide-react';
import { CoalTransaction, PurchaseOrder, ArrivalSchedule, ActiveTab } from '../types/coal';
import { TransactionTimelineModal } from './TransactionTimelineModal';
import { calculateDuration } from '../utils/timeUtils';
import { resolveTransactionRitInfo, getScheduleRitDetails } from '../utils/ritUtils';
import {
  calculateToleranceMetrics,
  validateWeighOutWeights,
  validateTransactionChronology,
} from '../utils/toleranceUtils';
import { downloadCsvFile } from '../utils/csvUtils';
import { formatDisplayTicketNumber } from '../utils/ticketUtils';
import { getISOWeekInfo } from '../utils/weeklySupplierPdfUtils';
import {
  buildReceivedPoGroups,
  exportReceivedPoPdf,
  getReceivedTxTimingInfo,
  ReceivedPoGroupSummary,
} from '../utils/poReceivedPdfUtils';
import { computePoOperationalSummary } from '../utils/poStatusUtils';

interface TransactionsTableProps {
  transactions: CoalTransaction[];
  purchaseOrders: PurchaseOrder[];
  schedules?: ArrivalSchedule[];
  onOpenTicket: (tx: CoalTransaction) => void;
  onNavigateToStage: (tab: ActiveTab, txId: string) => void;
  onUpdateTransaction?: (updatedTx: CoalTransaction) => void;
  canEditTransactions?: boolean;
  initialEditTxId?: string;
  onClearInitialEditTxId?: () => void;
}

const extractLocalDate = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

const extractLocalTime = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${min}`;
};

const combineDateAndTimeToIso = (dateStr: string, timeStr: string, fallbackIso?: string): string | undefined => {
  if (!dateStr && !timeStr) return undefined;
  const base = fallbackIso && !Number.isNaN(new Date(fallbackIso).getTime())
    ? new Date(fallbackIso)
    : new Date();

  if (dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    if (y && m && d) base.setFullYear(y, m - 1, d);
  }
  if (timeStr) {
    const [hh, mm] = timeStr.split(':').map(Number);
    if (!Number.isNaN(hh) && !Number.isNaN(mm)) {
      base.setHours(hh, mm, 0, 0);
    }
  }
  return base.toISOString();
};

const getTransactionWeekMeta = (isoDate?: string) => {
  if (!isoDate) return null;
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return null;
  return getISOWeekInfo(parsed);
};

export const TransactionsTable: React.FC<TransactionsTableProps> = ({
  transactions,
  purchaseOrders,
  schedules = [],
  onOpenTicket,
  onNavigateToStage,
  onUpdateTransaction,
  canEditTransactions = true,
  initialEditTxId,
  onClearInitialEditTxId,
}) => {
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [supplierFilter, setSupplierFilter] = useState<string>('');
  // Per-column header search filters
  const [colDate, setColDate] = useState('');
  const [colWeek, setColWeek] = useState('');
  const [colTicket, setColTicket] = useState('');
  const [colPlateDriver, setColPlateDriver] = useState('');
  const [colRitase, setColRitase] = useState('');
  const [colPoSupplier, setColPoSupplier] = useState('');
  const [colSj, setColSj] = useState('');
  const [colSjWeight, setColSjWeight] = useState('');
  const [colPoWeight, setColPoWeight] = useState('');
  const [colGross, setColGross] = useState('');
  const [colTare, setColTare] = useState('');
  const [colNetto, setColNetto] = useState('');
  const [colSusut, setColSusut] = useState('');
  const [colQc, setColQc] = useState('');
  const [colRemarks, setColRemarks] = useState('');
  const [selectedTimelineTx, setSelectedTimelineTx] = useState<CoalTransaction | null>(null);
  const [isPoDownloadMenuOpen, setIsPoDownloadMenuOpen] = useState(false);
  const [poSearchQuery, setPoSearchQuery] = useState('');
  const [selectedPoKeys, setSelectedPoKeys] = useState<string[]>([]);
  const [poDownloadDateFrom, setPoDownloadDateFrom] = useState('');
  const [poDownloadDateTo, setPoDownloadDateTo] = useState('');
  const poDownloadMenuRef = useRef<HTMLDivElement | null>(null);
  const [editingTx, setEditingTx] = useState<CoalTransaction | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<{
    vehiclePlate: string;
    driverName: string;
    driverPhone: string;
    transporterName: string;
    suratJalanNumber: string;
    suratJalanWeight: string;
    tarpCondition: 'BAIK_RAPAT' | 'RUSAK_ROBEK' | 'TANPA_TERPAL';
    securityNotes: string;
    ritCategory: string;
    ritRemarks: string;
    assignedStockpile: string;
    grossWeight: string;
    tareWeight: string;
    gateInDate: string;
    gateInTime: string;
    securityOfficer: string;
    weighInDate: string;
    weighInTime: string;
    weighInOperator: string;
    weighInNotes: string;
    unloadingDate: string;
    unloadingTime: string;
    unloadingChecker: string;
    unloadingNotes: string;
    weighOutDate: string;
    weighOutTime: string;
    weighOutOperator: string;
    weighOutNotes: string;
    gateOutDate: string;
    gateOutTime: string;
    gateOutOfficer: string;
    gateOutNotes: string;
  } | null>(null);

  const handleOpenEdit = (tx: CoalTransaction) => {
    const resolvedRit = resolveTransactionRitInfo(tx, transactions, schedules);
    setEditError(null);
    setEditingTx(tx);
    setEditForm({
      vehiclePlate: tx.vehiclePlate || '',
      driverName: tx.driverName || '',
      driverPhone: tx.driverPhone || '',
      transporterName: tx.transporterName || '',
      suratJalanNumber: tx.suratJalanNumber || '-',
      suratJalanWeight: String(Math.max(0, Number(tx.suratJalanWeight) || 0)),
      tarpCondition: tx.tarpCondition || 'BAIK_RAPAT',
      securityNotes: tx.securityNotes || '',
      ritCategory: resolvedRit.ritCategory,
      ritRemarks: resolvedRit.ritRemarks,
      assignedStockpile: tx.assignedStockpile || tx.unloadingStockpile || '',
      grossWeight: tx.grossWeight > 0 ? String(tx.grossWeight) : '',
      tareWeight: tx.tareWeight > 0 ? String(tx.tareWeight) : '',
      gateInDate: extractLocalDate(tx.gateInTime),
      gateInTime: extractLocalTime(tx.gateInTime),
      securityOfficer: tx.securityOfficer || '',
      weighInDate: extractLocalDate(tx.weighInTime),
      weighInTime: extractLocalTime(tx.weighInTime),
      weighInOperator: tx.weighInOperator || '',
      weighInNotes: tx.weighInNotes || '',
      unloadingDate: extractLocalDate(tx.unloadingEndTime),
      unloadingTime: extractLocalTime(tx.unloadingEndTime),
      unloadingChecker: tx.unloadingChecker || '',
      unloadingNotes: tx.unloadingNotes || '',
      weighOutDate: extractLocalDate(tx.weighOutTime),
      weighOutTime: extractLocalTime(tx.weighOutTime),
      weighOutOperator: tx.weighOutOperator || '',
      weighOutNotes: tx.weighOutNotes || '',
      gateOutDate: extractLocalDate(tx.gateOutTime),
      gateOutTime: extractLocalTime(tx.gateOutTime),
      gateOutOfficer: tx.gateOutOfficer || '',
      gateOutNotes: tx.gateOutNotes || '',
    });
  };

  useEffect(() => {
    if (!initialEditTxId) return;
    const target = transactions.find((t) => t.id === initialEditTxId);
    if (target) {
      if (canEditTransactions && onUpdateTransaction) {
        handleOpenEdit(target);
      } else {
        setColPlateDriver(target.vehiclePlate || '');
      }
    }
    onClearInitialEditTxId?.();
  }, [initialEditTxId, transactions, canEditTransactions, onUpdateTransaction]);

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTx || !editForm || !onUpdateTransaction) return;
    setEditError(null);

    const cleanPlate = editForm.vehiclePlate.toUpperCase().trim();
    if (!cleanPlate) {
      setEditError('Nomor Polisi (Nopol) wajib diisi pada Bagian 1.');
      return;
    }

    const parseWeightInput = (raw: string): number => {
      const normalized = String(raw ?? '').trim().replace(',', '.');
      if (!normalized) return 0;
      const num = Number(normalized);
      return Number.isFinite(num) && num >= 0 ? Math.round(num) : NaN;
    };

    const nextGross = parseWeightInput(editForm.grossWeight);
    const nextTare = parseWeightInput(editForm.tareWeight);
    const nextSjWeight = parseWeightInput(editForm.suratJalanWeight);

    if (Number.isNaN(nextGross) || Number.isNaN(nextTare) || Number.isNaN(nextSjWeight)) {
      setEditError('Nilai berat timbangan harus berupa angka positif yang valid.');
      return;
    }

    if (nextTare > 0) {
      const weightValidation = validateWeighOutWeights(nextGross, nextTare);
      if (!weightValidation.valid) {
        setEditError(weightValidation.error || 'Berat timbangan Gross & Tare tidak valid.');
        return;
      }
    }

    const resolveStageIso = (
      nextDate: string,
      nextTime: string,
      originalIso?: string,
      fallbackIso?: string
    ): { iso: string | undefined; changed: boolean } => {
      const origDate = extractLocalDate(originalIso);
      const origTime = extractLocalTime(originalIso);
      if (originalIso && nextDate === origDate && nextTime === origTime) {
        return { iso: originalIso, changed: false };
      }
      if (!nextDate && !nextTime) {
        return { iso: undefined, changed: Boolean(originalIso) };
      }
      return {
        iso: combineDateAndTimeToIso(nextDate, nextTime, originalIso || fallbackIso),
        changed: true,
      };
    };

    const gateInResolved = resolveStageIso(editForm.gateInDate, editForm.gateInTime, editingTx.gateInTime);
    const nextGateInIso = gateInResolved.iso || editingTx.gateInTime;
    if (!nextGateInIso) {
      setEditError('Tanggal & Jam Gate In (Pos Security Masuk) wajib diisi pada Bagian 2.');
      return;
    }

    const weighInResolved = resolveStageIso(
      editForm.weighInDate,
      editForm.weighInTime,
      editingTx.weighInTime,
      nextGateInIso
    );
    const unloadingResolved = resolveStageIso(
      editForm.unloadingDate,
      editForm.unloadingTime,
      editingTx.unloadingEndTime,
      weighInResolved.iso || nextGateInIso
    );
    const weighOutResolved = resolveStageIso(
      editForm.weighOutDate,
      editForm.weighOutTime,
      editingTx.weighOutTime,
      unloadingResolved.iso || nextGateInIso
    );
    const gateOutResolved = resolveStageIso(
      editForm.gateOutDate,
      editForm.gateOutTime,
      editingTx.gateOutTime,
      weighOutResolved.iso || nextGateInIso
    );

    const anyTimestampChanged =
      gateInResolved.changed ||
      weighInResolved.changed ||
      unloadingResolved.changed ||
      weighOutResolved.changed ||
      gateOutResolved.changed;

    if (anyTimestampChanged) {
      const chronoCheck = validateTransactionChronology({
        gateInTime: nextGateInIso,
        weighInTime: weighInResolved.iso,
        unloadingEndTime: unloadingResolved.iso,
        weighOutTime: weighOutResolved.iso,
        gateOutTime: gateOutResolved.iso,
      });
      if (!chronoCheck.valid) {
        setEditError(chronoCheck.error || 'Urutan tanggal/jam tahapan operasional tidak valid.');
        return;
      }
    }

    const po = purchaseOrders.find((p) => p.id === editingTx.poId);
    const tol = po?.tolerancePercentage || 5;
    const metrics = calculateToleranceMetrics({
      grossWeight: nextGross,
      tareWeight: nextTare,
      suratJalanWeight: nextSjWeight,
      tolerancePercentage: tol,
    });

    const updatedTx: CoalTransaction = {
      ...editingTx,
      vehiclePlate: cleanPlate,
      driverName: editForm.driverName.trim() || editingTx.driverName || '-',
      driverPhone: editForm.driverPhone.trim(),
      transporterName: editForm.transporterName.trim(),
      suratJalanNumber: editForm.suratJalanNumber.trim() || editingTx.suratJalanNumber || '-',
      suratJalanWeight: nextSjWeight,
      tarpCondition: editForm.tarpCondition,
      securityNotes: editForm.securityNotes.trim(),
      ritCategory: editForm.ritCategory.trim() || undefined,
      ritRemarks: editForm.ritRemarks.trim() || undefined,
      assignedStockpile: editForm.assignedStockpile.trim() || editingTx.assignedStockpile,
      unloadingStockpile: editForm.assignedStockpile.trim() || editingTx.unloadingStockpile,
      grossWeight: nextGross,
      tareWeight: nextTare,
      initialDiscrepancy: metrics.initialDiscrepancy,
      nettoWeight: metrics.nettoWeight,
      nettoTons: metrics.nettoTons,
      weightDifference: metrics.weightDifference,
      shrinkagePercentage: metrics.shrinkagePercentage,
      toleranceStatus: metrics.nettoWeight > 0 ? metrics.toleranceStatus : editingTx.toleranceStatus,
      claimPenaltyKg: metrics.nettoWeight > 0 ? metrics.claimPenaltyKg : editingTx.claimPenaltyKg,
      gateInTime: nextGateInIso,
      securityOfficer: editForm.securityOfficer.trim(),
      weighInTime: weighInResolved.iso,
      weighInOperator: editForm.weighInOperator.trim(),
      weighInNotes: editForm.weighInNotes.trim(),
      unloadingEndTime: unloadingResolved.iso,
      unloadingChecker: editForm.unloadingChecker.trim(),
      unloadingNotes: editForm.unloadingNotes.trim(),
      weighOutTime: weighOutResolved.iso,
      weighOutOperator: editForm.weighOutOperator.trim(),
      weighOutNotes: editForm.weighOutNotes.trim(),
      gateOutTime: gateOutResolved.iso,
      gateOutOfficer: editForm.gateOutOfficer.trim(),
      gateOutNotes: editForm.gateOutNotes.trim(),
    };

    onUpdateTransaction(updatedTx);
    setEditingTx(null);
    setEditForm(null);
    setEditError(null);
  };

  const DEFAULT_SCHEDULE_WEIGHT_KG = 33000;

  const getSchedulePerDeliveryKg = (sch: ArrivalSchedule): number => {
    const rawKg = Number(sch.estimatedTonnage || 0);
    if (rawKg <= 0) return 0;
    const trucks = Math.max(1, Number(sch.estimatedTruckCount || 1));
    return Math.round(rawKg / trucks);
  };

  const getTransactionPoWeightKg = (tx: CoalTransaction): number => {
    // 1. Cek jadwal pengiriman yang tertaut langsung (scheduleId)
    if (tx.scheduleId) {
      const directSchedule = schedules.find((s) => s.id === tx.scheduleId);
      if (directSchedule) {
        const kg = getSchedulePerDeliveryKg(directSchedule);
        if (kg > 0) return kg;
      }
    }

    // 2. Cocokkan jadwal pengiriman berdasarkan PO yang sama (RIT atau tanggal)
    const normPoNum = (tx.poNumber || '').trim().toLowerCase();
    const samePoSchedules = schedules.filter((s) => {
      if (s.status === 'CANCELLED') return false;
      if (tx.poId && s.poId === tx.poId) return true;
      return Boolean(normPoNum) && (s.poNumber || '').trim().toLowerCase() === normPoNum;
    });

    if (samePoSchedules.length > 0) {
      const ritInfo = resolveTransactionRitInfo(tx, transactions, schedules);
      const byRit = samePoSchedules.find(
        (s) =>
          getScheduleRitDetails(s, schedules).ritNumber === ritInfo.ritNumber &&
          getSchedulePerDeliveryKg(s) > 0
      );
      if (byRit) return getSchedulePerDeliveryKg(byRit);

      const txDate = (tx.scheduledDeliveryDate || tx.gateInTime || '').slice(0, 10);
      if (txDate) {
        const byDate = samePoSchedules.find(
          (s) => (s.etaDateTime || '').slice(0, 10) === txDate && getSchedulePerDeliveryKg(s) > 0
        );
        if (byDate) return getSchedulePerDeliveryKg(byDate);
      }

      const firstValid = samePoSchedules.find((s) => getSchedulePerDeliveryKg(s) > 0);
      if (firstValid) return getSchedulePerDeliveryKg(firstValid);
    }

    // 3. Default berat standar per jadwal pengiriman (33.000 Kg)
    return DEFAULT_SCHEDULE_WEIGHT_KG;
  };

  const getTransactionPoTolerance = (tx: CoalTransaction) => {
    const poWeightKg = getTransactionPoWeightKg(tx);
    const nettoKg = Number(tx.nettoWeight || 0);
    const matchedPo =
      (tx.poId ? purchaseOrders.find((p) => p.id === tx.poId) : undefined) ||
      purchaseOrders.find(
        (p) => (p.poNumber || '').trim().toLowerCase() === (tx.poNumber || '').trim().toLowerCase()
      );
    const toleranceLimit = Number(matchedPo?.tolerancePercentage || 5);

    if (nettoKg <= 0 || poWeightKg <= 0) {
      return {
        hasValue: false,
        poWeightKg,
        diffKg: 0,
        pct: 0,
        toleranceLimit,
        isExceeded: false,
      };
    }

    const diffKg = nettoKg - poWeightKg;
    const pct = Number(((diffKg / poWeightKg) * 100).toFixed(2));
    return {
      hasValue: true,
      poWeightKg,
      diffKg,
      pct,
      toleranceLimit,
      isExceeded: Math.abs(pct) > toleranceLimit,
    };
  };

  const isAnyColumnFilterActive = Boolean(
    colDate.trim() ||
      colWeek.trim() ||
      colTicket.trim() ||
      colPlateDriver.trim() ||
      colRitase.trim() ||
      colPoSupplier.trim() ||
      colSj.trim() ||
      colSjWeight.trim() ||
      colPoWeight.trim() ||
      colGross.trim() ||
      colTare.trim() ||
      colNetto.trim() ||
      colSusut.trim() ||
      colQc.trim() ||
      colRemarks.trim() ||
      statusFilter !== 'ALL'
  );

  const handleResetColumnFilters = () => {
    setColDate('');
    setColWeek('');
    setColTicket('');
    setColPlateDriver('');
    setColRitase('');
    setColPoSupplier('');
    setColSj('');
    setColSjWeight('');
    setColPoWeight('');
    setColGross('');
    setColTare('');
    setColNetto('');
    setColSusut('');
    setColQc('');
    setColRemarks('');
    setStatusFilter('ALL');
  };

  // Base filter (status dan seluruh kolom pencarian header — sebelum dropdown supplier)
  const baseFilteredTransactions = useMemo(() => {
    return transactions.filter((tx) => {
      const ritInfo = resolveTransactionRitInfo(tx, transactions, schedules);

      if (statusFilter !== 'ALL' && tx.status !== statusFilter) return false;

      // Filter kolom: Tgl Kedatangan
      if (colDate.trim()) {
        const dq = colDate.toLowerCase().trim();
        const dateStr = tx.gateInTime
          ? new Date(tx.gateInTime).toLocaleDateString('id-ID', {
              day: '2-digit',
              month: '2-digit',
              year: 'numeric',
            }).toLowerCase()
          : '';
        const timeStr = tx.gateInTime
          ? `${new Date(tx.gateInTime).toLocaleTimeString('id-ID', {
              hour: '2-digit',
              minute: '2-digit',
            })} wib`.toLowerCase()
          : '';
        const isoDate = (tx.gateInTime || '').slice(0, 10).toLowerCase();
        if (!dateStr.includes(dq) && !timeStr.includes(dq) && !isoDate.includes(dq)) return false;
      }

      // Filter kolom: Week
      if (colWeek.trim()) {
        const wq = colWeek.toLowerCase().trim();
        const wkInfo = getTransactionWeekMeta(tx.gateInTime || tx.suratJalanDate);
        if (!wkInfo) return false;
        const searchable = `w-${wkInfo.weekNumber} w${wkInfo.weekNumber} week ${wkInfo.weekNumber} minggu ${wkInfo.weekNumber} ${wkInfo.shortLabel} ${wkInfo.rangeShort}`.toLowerCase();
        if (!searchable.includes(wq)) return false;
      }

      // Filter kolom: No Tiket & Antrean
      if (colTicket.trim()) {
        const tq = colTicket.toLowerCase().trim();
        const displayTicket = formatDisplayTicketNumber(tx.ticketNumber);
        const combined = `${displayTicket} ${tx.ticketNumber || ''} ${tx.queueNumber || ''}`.toLowerCase();
        if (!combined.includes(tq)) return false;
      }

      // Filter kolom: No Polisi / Driver
      if (colPlateDriver.trim()) {
        const pq = colPlateDriver.toLowerCase().trim();
        const combined = `${tx.vehiclePlate || ''} ${tx.driverName || ''} ${tx.transporterName || ''}`.toLowerCase();
        if (!combined.includes(pq)) return false;
      }

      // Filter kolom: Ritase
      if (colRitase.trim()) {
        const ritq = colRitase.toLowerCase().trim();
        const combined = `${ritInfo.ritCategory} rit ${ritInfo.ritNumber} ${ritInfo.ritRemarks}`.toLowerCase();
        if (!combined.includes(ritq)) return false;
      }

      // Filter kolom: PO & Supplier
      if (colPoSupplier.trim()) {
        const psq = colPoSupplier.toLowerCase().trim();
        const combined = `${tx.poNumber || ''} ${tx.supplierName || ''}`.toLowerCase();
        if (!combined.includes(psq)) return false;
      }

      // Filter kolom: No. Surat Jalan (SJ)
      if (colSj.trim()) {
        const sjq = colSj.toLowerCase().trim();
        const sjNumber = (tx.suratJalanNumber || '').toLowerCase();
        if (!sjNumber.includes(sjq)) return false;
      }

      // Filter kolom: Berat Surat Jalan
      if (colSjWeight.trim()) {
        const sjwq = colSjWeight.toLowerCase().trim();
        const rawWeight = String(tx.suratJalanWeight || 0);
        const fmtWeight = `${(tx.suratJalanWeight || 0).toLocaleString('id-ID')} kg ${((tx.suratJalanWeight || 0) / 1000).toFixed(2)} ton`.toLowerCase();
        if (!rawWeight.includes(sjwq.replace(/\s+/g, '')) && !fmtWeight.includes(sjwq)) return false;
      }

      // Filter kolom: Berat PO
      if (colPoWeight.trim()) {
        const powq = colPoWeight.toLowerCase().trim();
        const poWeightKg = getTransactionPoWeightKg(tx);
        const rawPoWeight = String(poWeightKg);
        const fmtPoWeight = `${poWeightKg.toLocaleString('id-ID')} kg ${(poWeightKg / 1000).toFixed(2)} ton ${(poWeightKg / 1000).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ton`.toLowerCase();
        if (!rawPoWeight.includes(powq.replace(/\s+/g, '')) && !fmtPoWeight.includes(powq)) return false;
      }

      // Filter kolom: Gross (kg)
      if (colGross.trim()) {
        const gq = colGross.toLowerCase().trim().replace(/\s+/g, '');
        const rawGross = String(tx.grossWeight || 0);
        const fmtGross = (tx.grossWeight || 0).toLocaleString('id-ID');
        if (!rawGross.includes(gq) && !fmtGross.toLowerCase().includes(gq)) return false;
      }

      // Filter kolom: Tare (kg)
      if (colTare.trim()) {
        const trq = colTare.toLowerCase().trim().replace(/\s+/g, '');
        const rawTare = String(tx.tareWeight || 0);
        const fmtTare = (tx.tareWeight || 0).toLocaleString('id-ID');
        if (!rawTare.includes(trq) && !fmtTare.toLowerCase().includes(trq)) return false;
      }

      // Filter kolom: Netto Pabrik
      if (colNetto.trim()) {
        const nq = colNetto.toLowerCase().trim();
        const rawNetto = String(tx.nettoWeight || 0);
        const fmtNetto = `${(tx.nettoWeight || 0).toLocaleString('id-ID')} kg ${(tx.nettoTons || 0).toFixed(2)} ton`.toLowerCase();
        if (!rawNetto.includes(nq.replace(/\s+/g, '')) && !fmtNetto.includes(nq)) return false;
      }

      // Filter kolom: Toleransi (%) — Berat PO vs Netto Pabrik
      if (colSusut.trim()) {
        const sq = colSusut.toLowerCase().trim();
        const poTol = getTransactionPoTolerance(tx);
        const tolStr = poTol.hasValue
          ? `${poTol.pct > 0 ? '+' : ''}${poTol.pct.toFixed(2)}%`
          : '-';
        if (!tolStr.toLowerCase().includes(sq)) return false;
      }

      // Filter kolom: Kualitas QC
      if (colQc.trim()) {
        const qcq = colQc.toLowerCase().trim();
        const qcText = tx.labResults?.calorieGAR
          ? `${tx.labResults.calorieGAR} kcal tm ${Number(tx.labResults.totalMoisture).toFixed(1)}% ${tx.qcStatus || ''} ${tx.visualAssessment?.moistureVisual || ''}`
          : Boolean(tx.weighOutTime) || tx.status === 'GATE_OUT' || tx.status === 'COMPLETED'
            ? 'menunggu pic qc'
            : 'pasca timbang out';
        if (!qcText.toLowerCase().includes(qcq)) return false;
      }

      // Filter kolom: Keterangan
      if (colRemarks.trim()) {
        const rq = colRemarks.toLowerCase().trim();
        const combined = `${ritInfo.ritCategory} ${ritInfo.ritRemarks} ${tx.securityNotes || ''}`.toLowerCase();
        if (!combined.includes(rq)) return false;
      }

      return true;
    });
  }, [
    transactions,
    purchaseOrders,
    schedules,
    statusFilter,
    colDate,
    colWeek,
    colTicket,
    colPlateDriver,
    colRitase,
    colPoSupplier,
    colSj,
    colSjWeight,
    colPoWeight,
    colGross,
    colTare,
    colNetto,
    colSusut,
    colQc,
    colRemarks,
  ]);

  // Daftar nama supplier yang sudah terinput (dari transaksi, PO, dan jadwal) diurutkan alfabetis
  const registeredSupplierOptions = useMemo(() => {
    const countMap = new Map<string, number>();

    transactions.forEach((tx) => {
      const name = (tx.supplierName || '').trim();
      if (name && !countMap.has(name)) countMap.set(name, 0);
    });
    purchaseOrders.forEach((po) => {
      const name = (po.supplierName || '').trim();
      if (name && !countMap.has(name)) countMap.set(name, 0);
    });
    schedules.forEach((sch) => {
      const name = (sch.supplierName || '').trim();
      if (name && !countMap.has(name)) countMap.set(name, 0);
    });

    baseFilteredTransactions.forEach((tx) => {
      const name = (tx.supplierName || '').trim();
      if (name) {
        countMap.set(name, (countMap.get(name) || 0) + 1);
      }
    });

    return Array.from(countMap.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name, 'id'));
  }, [transactions, purchaseOrders, schedules, baseFilteredTransactions]);

  const filteredTransactions = useMemo(() => {
    if (!supplierFilter) return baseFilteredTransactions;
    return baseFilteredTransactions.filter(
      (tx) => (tx.supplierName || '').trim() === supplierFilter
    );
  }, [baseFilteredTransactions, supplierFilter]);

  // Sort transactions: input terbaru ditampilkan paling atas (newest first)
  const sortedTransactions = useMemo(() => {
    return [...filteredTransactions].sort((a, b) => {
      const timeA = new Date(a.gateInTime || a.suratJalanDate || 0).getTime();
      const timeB = new Date(b.gateInTime || b.suratJalanDate || 0).getTime();
      if (timeA !== timeB) return timeB - timeA;
      return (b.id || '').localeCompare(a.id || '');
    });
  }, [filteredTransactions]);

  // Pagination Operasional Batubara (Maksimal 10 data per halaman)
  const TX_PAGE_SIZE = 10;
  const [currentPage, setCurrentPage] = useState(1);

  useEffect(() => {
    setCurrentPage(1);
  }, [
    statusFilter,
    supplierFilter,
    colDate,
    colWeek,
    colTicket,
    colPlateDriver,
    colRitase,
    colPoSupplier,
    colSj,
    colSjWeight,
    colPoWeight,
    colGross,
    colTare,
    colNetto,
    colSusut,
    colQc,
    colRemarks,
  ]);

  const totalPages = Math.max(1, Math.ceil(sortedTransactions.length / TX_PAGE_SIZE));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const startIndex = (safeCurrentPage - 1) * TX_PAGE_SIZE;
  const endIndex = Math.min(startIndex + TX_PAGE_SIZE, sortedTransactions.length);
  const paginatedTransactions = sortedTransactions.slice(startIndex, endIndex);

  const csvHeaders = [
    'Tanggal Kedatangan (Pos)',
    'Week',
    'Jam Masuk (WIB)',
    'Jam Keluar (WIB)',
    'Durasi Waktu',
    'No Tiket',
    'No Antrean',
    'Status',
    'No PO',
    'Supplier',
    'No Polisi',
    'Driver',
    'Transporter',
    'Jam Gate In',
    'No Surat Jalan',
    'Berat SJ (kg)',
    'Berat PO (kg)',
    'Gross Timbang Masuk (kg)',
    'Tare Timbang Keluar (kg)',
    'Netto Pabrik (kg)',
    'Netto (Ton)',
    'Selisih PO vs Netto (kg)',
    'Toleransi PO vs Netto (%)',
    'Kalori QC (kcal/kg)',
    'Total Moisture (%)',
    'Ash (%)',
    'Sulfur (%)',
    'Status QC',
    'Stockpile Alokasi',
    'Kategori RIT',
    'Keterangan Pengiriman',
    'Jam Gate Out',
  ];

  const buildCsvRows = (txList: CoalTransaction[]) =>
    txList.map((tx) => {
      const ritInfo = resolveTransactionRitInfo(tx, transactions, schedules);
      const poTol = getTransactionPoTolerance(tx);
      const poWeightKg = poTol.poWeightKg;
      const wkInfo = getTransactionWeekMeta(tx.gateInTime || tx.suratJalanDate);
      const timing = getReceivedTxTimingInfo(tx);
      return [
        tx.gateInTime ? new Date(tx.gateInTime).toLocaleDateString('id-ID') : '',
        wkInfo ? `Week ${wkInfo.weekNumber} (${wkInfo.rangeShort})` : '',
        timing.jamMasukLabel,
        timing.jamKeluarLabel,
        timing.durationLabel,
        formatDisplayTicketNumber(tx.ticketNumber),
        tx.queueNumber,
        tx.status,
        tx.poNumber,
        tx.supplierName,
        tx.vehiclePlate,
        tx.driverName,
        tx.transporterName,
        tx.gateInTime || '',
        tx.suratJalanNumber,
        tx.suratJalanWeight || 0,
        poWeightKg,
        tx.grossWeight || 0,
        tx.tareWeight || 0,
        tx.nettoWeight || 0,
        tx.nettoTons || 0,
        poTol.hasValue ? poTol.diffKg : 0,
        poTol.hasValue ? poTol.pct : 0,
        tx.labResults?.calorieGAR || '',
        tx.labResults?.totalMoisture || '',
        tx.labResults?.ashContent || '',
        tx.labResults?.totalSulfur || '',
        tx.qcStatus || '',
        tx.assignedStockpile || '',
        ritInfo.ritCategory,
        ritInfo.ritRemarks,
        tx.gateOutTime || '',
      ];
    });

  const exportToCSV = () => {
    downloadCsvFile(
      `rekap_transaksi_batubara_${new Date().toISOString().slice(0, 10)}.csv`,
      csvHeaders,
      buildCsvRows(sortedTransactions)
    );
  };

  useEffect(() => {
    if (!isPoDownloadMenuOpen) return;
    const handleMouseDown = (event: MouseEvent) => {
      if (
        poDownloadMenuRef.current &&
        !poDownloadMenuRef.current.contains(event.target as Node)
      ) {
        setIsPoDownloadMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsPoDownloadMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isPoDownloadMenuOpen]);

  const supplierScopedReceivedTxs = useMemo(() => {
    if (!supplierFilter) return transactions;
    return transactions.filter((tx) => (tx.supplierName || '').trim() === supplierFilter);
  }, [transactions, supplierFilter]);

  const normalizedPoDateRange = useMemo(() => {
    const rawFrom = poDownloadDateFrom.trim();
    const rawTo = poDownloadDateTo.trim();
    if (rawFrom && rawTo && rawFrom > rawTo) {
      return { from: rawTo, to: rawFrom };
    }
    return { from: rawFrom, to: rawTo };
  }, [poDownloadDateFrom, poDownloadDateTo]);

  const hasPoDownloadDateFilter = Boolean(
    normalizedPoDateRange.from || normalizedPoDateRange.to
  );

  const poDownloadPeriodLabel = useMemo(() => {
    const fmt = (isoDate: string) => {
      if (!isoDate) return '';
      const parts = isoDate.split('-');
      return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : isoDate;
    };
    const { from, to } = normalizedPoDateRange;
    if (from && to) return `${fmt(from)} s/d ${fmt(to)}`;
    if (from) return `Mulai ${fmt(from)}`;
    if (to) return `Sampai ${fmt(to)}`;
    return '';
  }, [normalizedPoDateRange]);

  const getTxDownloadDateKey = (tx: CoalTransaction): string => {
    const raw = tx.gateInTime || tx.suratJalanDate || tx.weighOutTime || tx.createdAt || '';
    if (!raw) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) return raw.trim();
    return extractLocalDate(raw);
  };

  const baseReceivedPoCount = useMemo(
    () => buildReceivedPoGroups(supplierScopedReceivedTxs, purchaseOrders).length,
    [supplierScopedReceivedTxs, purchaseOrders]
  );

  const dateFilteredReceivedTxs = useMemo(() => {
    if (!hasPoDownloadDateFilter) return supplierScopedReceivedTxs;
    const { from, to } = normalizedPoDateRange;
    return supplierScopedReceivedTxs.filter((tx) => {
      const dateKey = getTxDownloadDateKey(tx);
      if (!dateKey) return false;
      if (from && dateKey < from) return false;
      if (to && dateKey > to) return false;
      return true;
    });
  }, [supplierScopedReceivedTxs, hasPoDownloadDateFilter, normalizedPoDateRange]);

  const receivedPoGroups = useMemo(
    () => buildReceivedPoGroups(dateFilteredReceivedTxs, purchaseOrders),
    [dateFilteredReceivedTxs, purchaseOrders]
  );

  const filteredReceivedPoGroups = useMemo(() => {
    const q = poSearchQuery.trim().toLowerCase();
    if (!q) return receivedPoGroups;
    return receivedPoGroups.filter(
      (grp) =>
        grp.poNumber.toLowerCase().includes(q) ||
        grp.supplierName.toLowerCase().includes(q)
    );
  }, [receivedPoGroups, poSearchQuery]);

  const selectedPoKeySet = useMemo(() => new Set(selectedPoKeys), [selectedPoKeys]);

  const selectedReceivedPoGroups = useMemo(
    () => receivedPoGroups.filter((g) => selectedPoKeySet.has(g.poKey)),
    [receivedPoGroups, selectedPoKeySet]
  );

  const targetDownloadGroups =
    selectedReceivedPoGroups.length > 0 ? selectedReceivedPoGroups : receivedPoGroups;

  const totalTargetPoTons = useMemo(
    () => targetDownloadGroups.reduce((sum, g) => sum + g.receivedTonnageTons, 0),
    [targetDownloadGroups]
  );
  const totalTargetPoRits = useMemo(
    () => targetDownloadGroups.reduce((sum, g) => sum + g.ritCount, 0),
    [targetDownloadGroups]
  );

  const allVisiblePoChecked =
    filteredReceivedPoGroups.length > 0 &&
    filteredReceivedPoGroups.every((g) => selectedPoKeySet.has(g.poKey));

  const togglePoKeySelection = (poKey: string) => {
    setSelectedPoKeys((prev) =>
      prev.includes(poKey) ? prev.filter((k) => k !== poKey) : [...prev, poKey]
    );
  };

  const handleToggleAllVisiblePoSelection = () => {
    const visibleKeys = filteredReceivedPoGroups.map((g) => g.poKey);
    if (visibleKeys.length === 0) return;
    if (allVisiblePoChecked) {
      const visibleSet = new Set(visibleKeys);
      setSelectedPoKeys((prev) => prev.filter((k) => !visibleSet.has(k)));
    } else {
      setSelectedPoKeys((prev) => Array.from(new Set([...prev, ...visibleKeys])));
    }
  };

  const exportReceivedPoCsv = (groups: ReceivedPoGroupSummary[], singlePoNumber?: string) => {
    const txs = groups.flatMap((g) => g.transactions);
    if (txs.length === 0) return;
    const resolvedSinglePo =
      singlePoNumber || (groups.length === 1 ? groups[0].poNumber : undefined);
    const slug = (
      resolvedSinglePo ||
      (selectedReceivedPoGroups.length > 0 && !singlePoNumber
        ? `${groups.length}_PO_terpilih`
        : supplierFilter || 'semua_PO')
    )
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32);
    const periodSuffix = hasPoDownloadDateFilter
      ? `_${normalizedPoDateRange.from || 'awal'}_sd_${normalizedPoDateRange.to || 'akhir'}`
      : '';
    const dateStamp = new Date().toISOString().slice(0, 10);
    const fileName = resolvedSinglePo
      ? `rekap_penerimaan_PO_${slug}${periodSuffix}_${dateStamp}.csv`
      : `rekap_PO_diterima_${slug}${periodSuffix}_${dateStamp}.csv`;
    downloadCsvFile(fileName, csvHeaders, buildCsvRows(txs));
  };

  const handleExportReceivedPoPdf = (groups: ReceivedPoGroupSummary[], singlePoNumber?: string) => {
    if (groups.length === 0) return;
    const resolvedSinglePo =
      singlePoNumber || (groups.length === 1 ? groups[0].poNumber : undefined);
    exportReceivedPoPdf({
      poGroups: groups,
      allTransactions: transactions,
      schedules,
      getPoWeightKg: getTransactionPoWeightKg,
      selectedSupplierLabel: supplierFilter || undefined,
      singlePoNumber: resolvedSinglePo,
      periodLabel: poDownloadPeriodLabel || undefined,
    });
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white border border-slate-300 rounded-xl p-5 shadow-sm">
        <div>
          <h2 className="text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <FileText className="w-5 h-5 text-amber-500 shrink-0" />
            <span className="text-slate-900">Riwayat Operasional Penerimaan Batubara</span>
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Log komprehensif data kedatangan armada, verifikasi surat jalan, rekonsiliasi timbangan jembatan, dan parameter uji mutu QC
          </p>
        </div>
      </div>

      {/* Filter Tabs (Kiri) + Dropdown Supplier & Ekspor CSV (Kanan) */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-slate-400">Status Alur:</span>
          <div className="flex flex-wrap items-center gap-1 bg-slate-900 p-1 rounded-lg border border-slate-800">
            {[
              { id: 'ALL', label: 'Semua' },
              { id: 'GATE_IN', label: 'Gate In' },
              { id: 'TIMBANG_MASUK', label: 'Timbang Gross' },
              { id: 'BONGKAR', label: 'Bongkar' },
              { id: 'TIMBANG_KELUAR', label: 'Timbang Tare' },
              { id: 'GATE_OUT', label: 'Gate Out (Penyelesaian)' },
              { id: 'COMPLETED', label: 'Selesai (Completed)' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setStatusFilter(item.id)}
                className={`px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
                  statusFilter === item.id
                    ? 'bg-amber-500 text-slate-950 font-bold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Dropdown Filter Nama Supplier yang Sudah Terinput */}
          <div className="relative flex items-center">
            <Building2 className="w-3.5 h-3.5 text-amber-600 absolute left-2.5 pointer-events-none" />
            <select
              aria-label="Filter Nama Supplier"
              value={supplierFilter}
              onChange={(e) => setSupplierFilter(e.target.value)}
              className="appearance-none bg-white border border-slate-300 hover:border-amber-500 focus:border-amber-500 focus:outline-none rounded-lg pl-8 pr-8 py-1.5 text-xs font-semibold text-slate-800 shadow-xs cursor-pointer transition-colors min-w-[210px] max-w-[290px]"
            >
              <option value="">
                Semua Supplier ({baseFilteredTransactions.length} Data)
              </option>
              {registeredSupplierOptions.map((sup) => (
                <option key={sup.name} value={sup.name}>
                  {sup.name} ({sup.count} Data)
                </option>
              ))}
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-slate-500 absolute right-2.5 pointer-events-none" />
          </div>

          {supplierFilter && (
            <button
              type="button"
              onClick={() => setSupplierFilter('')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 transition-colors cursor-pointer"
              title="Reset filter supplier"
            >
              <X className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          )}

          <button
            type="button"
            onClick={exportToCSV}
            className="flex items-center gap-1.5 px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-lg border border-slate-700 transition-colors shadow-sm cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-emerald-400" />
            <span>Ekspor CSV / Excel</span>
          </button>

          {/* Dropdown Download Per Kode PO yang Sudah Diterima */}
          <div className="relative" ref={poDownloadMenuRef}>
            <button
              type="button"
              onClick={() => setIsPoDownloadMenuOpen((prev) => !prev)}
              disabled={baseReceivedPoCount === 0}
              aria-expanded={isPoDownloadMenuOpen}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition-colors shadow-xs ${
                baseReceivedPoCount > 0
                  ? 'bg-amber-500 hover:bg-amber-600 text-slate-950 border-amber-600 cursor-pointer'
                  : 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
              }`}
              title={
                baseReceivedPoCount > 0
                  ? 'Download rekap penerimaan (PDF / CSV) per kode PO yang sudah diterima'
                  : 'Belum ada kode PO yang sudah diterima'
              }
            >
              <FileDown
                className={`w-3.5 h-3.5 shrink-0 ${
                  baseReceivedPoCount > 0 ? 'text-slate-950' : 'text-slate-400'
                }`}
              />
              <span>Download Per Kode PO</span>
              <span
                className={`font-mono-num text-[10.5px] font-bold px-1.5 py-0.5 rounded border ${
                  baseReceivedPoCount > 0
                    ? 'bg-white/90 text-amber-950 border-amber-700/25'
                    : 'bg-slate-200/70 text-slate-400 border-slate-300'
                }`}
              >
                {selectedReceivedPoGroups.length > 0
                  ? `${selectedReceivedPoGroups.length}/${receivedPoGroups.length}`
                  : receivedPoGroups.length}
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${
                  baseReceivedPoCount > 0 ? 'text-slate-900' : 'text-slate-400'
                } ${isPoDownloadMenuOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {isPoDownloadMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-1.5 w-[21rem] sm:w-[26rem] rounded-xl bg-white border border-slate-300 shadow-xl p-2.5 z-40 space-y-2 text-left"
              >
                <div className="px-1.5 pb-1.5 border-b border-slate-100 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-800">
                      Download Per Kode PO Diterima
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {supplierFilter
                        ? `Filter Supplier: ${supplierFilter}`
                        : 'Ceklist kode PO & tentukan periode tanggal bila perlu'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsPoDownloadMenuOpen(false)}
                    className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                    aria-label="Tutup menu download PO"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Filter Range Periode Tanggal */}
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-slate-700">
                      <Calendar className="w-3 h-3 text-amber-600" />
                      <span>Periode Tanggal Kedatangan</span>
                    </span>
                    {hasPoDownloadDateFilter && (
                      <button
                        type="button"
                        onClick={() => {
                          setPoDownloadDateFrom('');
                          setPoDownloadDateTo('');
                        }}
                        className="text-[10px] font-semibold text-rose-600 hover:text-rose-800 cursor-pointer"
                      >
                        Reset Tanggal
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
                    <input
                      type="date"
                      aria-label="Dari Tanggal"
                      value={poDownloadDateFrom}
                      onChange={(e) => setPoDownloadDateFrom(e.target.value)}
                      className="w-full px-2 py-1 text-[11px] font-mono-num rounded-md border border-slate-300 bg-white text-slate-800 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500"
                    />
                    <span className="text-[10px] font-semibold text-slate-500">s/d</span>
                    <input
                      type="date"
                      aria-label="Sampai Tanggal"
                      value={poDownloadDateTo}
                      onChange={(e) => setPoDownloadDateTo(e.target.value)}
                      className="w-full px-2 py-1 text-[11px] font-mono-num rounded-md border border-slate-300 bg-white text-slate-800 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500"
                    />
                  </div>
                </div>

                {/* Rekap Gabungan Semua atau Kode PO Terpilih */}
                <div
                  className={`rounded-lg border p-2 flex items-center justify-between gap-2 ${
                    selectedReceivedPoGroups.length > 0
                      ? 'bg-amber-50/80 border-amber-300'
                      : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold text-slate-900">
                      {selectedReceivedPoGroups.length > 0
                        ? `Kode PO Terpilih (${selectedReceivedPoGroups.length} dari ${receivedPoGroups.length} PO)`
                        : `Semua Kode PO Diterima (${receivedPoGroups.length} PO)`}
                    </div>
                    <div className="text-[10px] font-mono-num text-slate-600">
                      {totalTargetPoRits} Rit ·{' '}
                      {totalTargetPoTons.toLocaleString('id-ID', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}{' '}
                      Ton Netto
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={targetDownloadGroups.length === 0}
                      onClick={() => {
                        handleExportReceivedPoPdf(targetDownloadGroups);
                        setIsPoDownloadMenuOpen(false);
                      }}
                      className="px-2 py-1 rounded-md bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300 text-[10.5px] font-bold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      title={
                        selectedReceivedPoGroups.length > 0
                          ? `Download PDF ${selectedReceivedPoGroups.length} kode PO terpilih`
                          : 'Download PDF rekap seluruh kode PO diterima'
                      }
                    >
                      PDF
                    </button>
                    <button
                      type="button"
                      disabled={targetDownloadGroups.length === 0}
                      onClick={() => {
                        exportReceivedPoCsv(targetDownloadGroups);
                        setIsPoDownloadMenuOpen(false);
                      }}
                      className="px-2 py-1 rounded-md bg-emerald-100 hover:bg-emerald-200 text-emerald-950 border border-emerald-300 text-[10.5px] font-bold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      title={
                        selectedReceivedPoGroups.length > 0
                          ? `Download CSV/Excel ${selectedReceivedPoGroups.length} kode PO terpilih`
                          : 'Download CSV/Excel rekap seluruh kode PO diterima'
                      }
                    >
                      CSV
                    </button>
                  </div>
                </div>

                {/* Cari Kode PO */}
                {receivedPoGroups.length > 3 && (
                  <div className="relative flex items-center">
                    <Search className="w-3 h-3 text-slate-400 absolute left-2.5 pointer-events-none" />
                    <input
                      type="text"
                      value={poSearchQuery}
                      onChange={(e) => setPoSearchQuery(e.target.value)}
                      placeholder="Cari kode PO atau supplier..."
                      className="w-full pl-7 pr-6 py-1.5 text-[11px] rounded-lg border border-slate-300 bg-slate-50 focus:bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500"
                    />
                    {poSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setPoSearchQuery('')}
                        className="absolute right-2 text-slate-400 hover:text-slate-700 text-xs cursor-pointer"
                      >
                        ×
                      </button>
                    )}
                  </div>
                )}

                {/* Bar Kontrol Ceklist Kode PO */}
                {filteredReceivedPoGroups.length > 0 && (
                  <div className="flex items-center justify-between px-1 text-[10.5px]">
                    <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={allVisiblePoChecked}
                        onChange={handleToggleAllVisiblePoSelection}
                        className="w-3.5 h-3.5 rounded border-slate-300 text-amber-600 focus:ring-amber-500 cursor-pointer"
                      />
                      <span>Pilih Semua ({filteredReceivedPoGroups.length} PO)</span>
                    </label>
                    {selectedPoKeys.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedPoKeys([])}
                        className="text-[10px] font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                      >
                        Bersihkan ({selectedPoKeys.length})
                      </button>
                    )}
                  </div>
                )}

                {/* Daftar Masing-Masing Kode PO yang Sudah Diterima */}
                <div className="max-h-60 overflow-y-auto space-y-1.5 pr-0.5">
                  {filteredReceivedPoGroups.length === 0 ? (
                    <div className="py-4 text-center text-[11px] text-slate-500">
                      {hasPoDownloadDateFilter
                        ? 'Tidak ada data penerimaan PO pada periode tanggal ini.'
                        : 'Kode PO tidak ditemukan.'}
                    </div>
                  ) : (
                    filteredReceivedPoGroups.map((group) => {
                      const poSummary = group.matchedPo
                        ? computePoOperationalSummary(group.matchedPo, schedules, transactions)
                        : null;
                      const isPoClosed = Boolean(
                        poSummary?.isClosedByQuota || group.matchedPo?.status === 'CLOSED'
                      );
                      const isChecked = selectedPoKeySet.has(group.poKey);
                      return (
                      <div
                        key={group.poKey}
                        className={`rounded-lg border p-2 flex items-center justify-between gap-2 transition-colors ${
                          isChecked
                            ? isPoClosed
                              ? 'border-red-400 bg-red-100/70 ring-1 ring-red-300'
                              : 'border-amber-400 bg-amber-50/70 ring-1 ring-amber-300'
                            : isPoClosed
                              ? 'border-red-200 bg-red-50/75 hover:border-red-300 hover:bg-red-100/60'
                              : 'border-slate-200 hover:border-amber-300 bg-white hover:bg-amber-50/30'
                        }`}
                      >
                        <label className="flex items-start gap-2 min-w-0 flex-1 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => togglePoKeySelection(group.poKey)}
                            aria-label={`Pilih Kode PO ${group.poNumber}`}
                            className="mt-0.5 w-3.5 h-3.5 rounded border-slate-300 text-amber-600 focus:ring-amber-500 shrink-0 cursor-pointer"
                          />
                          <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono-num text-[11px] font-extrabold px-1.5 py-0.5 rounded bg-amber-50 text-amber-950 border border-amber-300">
                              {group.poNumber}
                            </span>
                            {group.matchedPo?.status && (() => {
                              const badgeLabel = isPoClosed
                                ? 'PO Close'
                                : group.matchedPo.status === 'HOLD'
                                  ? 'HOLD'
                                  : 'ACTIVE';
                              return (
                                <span
                                  className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded border ${
                                    isPoClosed
                                      ? 'bg-red-100/75 text-red-700 border-red-200'
                                      : group.matchedPo.status === 'HOLD'
                                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                                        : 'bg-sky-50 text-sky-800 border-sky-200'
                                  }`}
                                >
                                  {badgeLabel}
                                </span>
                              );
                            })()}
                          </div>
                          <div
                            className="text-[10.5px] font-semibold text-slate-700 truncate mt-0.5"
                            title={group.supplierName}
                          >
                            {group.supplierName}
                          </div>
                          <div className="text-[10px] font-mono-num text-slate-500">
                            {group.ritCount} Rit ·{' '}
                            <strong className="text-slate-800">
                              {group.receivedTonnageTons.toLocaleString('id-ID', {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}{' '}
                              Ton
                            </strong>
                            {group.targetTonnageKg > 0 && (
                              <span>
                                {' '}
                                ({group.realizationPct}% dari{' '}
                                {(group.targetTonnageKg / 1000).toLocaleString('id-ID', {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                })}{' '}
                                T)
                              </span>
                            )}
                          </div>
                          </div>
                        </label>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              handleExportReceivedPoPdf([group], group.poNumber);
                              setIsPoDownloadMenuOpen(false);
                            }}
                            className="px-2 py-1 rounded-md bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 text-[10.5px] font-bold transition-colors cursor-pointer"
                            title={`Download PDF penerimaan PO ${group.poNumber}`}
                          >
                            PDF
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              exportReceivedPoCsv([group], group.poNumber);
                              setIsPoDownloadMenuOpen(false);
                            }}
                            className="px-2 py-1 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-300 text-[10.5px] font-bold transition-colors cursor-pointer"
                            title={`Download CSV/Excel penerimaan PO ${group.poNumber}`}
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
        </div>
      </div>

      {/* Full Data Container (Mobile Cards + Desktop Table) */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden shadow-sm">
        {/* Mobile View: Cards (Visible on screens below md) */}
        <div className="block md:hidden divide-y divide-slate-800">
          {filteredTransactions.length === 0 ? (
            <div className="p-8 text-center text-slate-500 text-xs">
              Tidak ada transaksi yang cocok dengan filter pencarian.
            </div>
          ) : (
            paginatedTransactions.map((tx) => {
              let badgeStyle = 'text-slate-400 bg-slate-800 border-slate-700';
              if (tx.status === 'COMPLETED') badgeStyle = 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30';
              else if (tx.status === 'GATE_IN') badgeStyle = 'text-blue-400 bg-blue-500/10 border-blue-500/30';
              else if (tx.status === 'TIMBANG_MASUK') badgeStyle = 'text-amber-400 bg-amber-500/10 border-amber-500/30';
              else if (tx.status === 'QC_CHECK') badgeStyle = 'text-indigo-400 bg-indigo-500/10 border-indigo-500/30';
              else if (tx.status === 'BONGKAR') badgeStyle = 'text-sky-400 bg-sky-500/10 border-sky-500/30';
              else if (tx.status === 'TIMBANG_KELUAR') badgeStyle = 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30';
              else if (tx.status === 'GATE_OUT') badgeStyle = 'text-rose-400 bg-rose-500/10 border-rose-500/30';

              let nextTab: ActiveTab = 'weigh-in';
              if (tx.status === 'GATE_IN') nextTab = 'weigh-in';
              else if (tx.status === 'TIMBANG_MASUK') nextTab = 'unloading';
              else if (tx.status === 'QC_CHECK') nextTab = 'unloading';
              else if (tx.status === 'BONGKAR') nextTab = 'weigh-out';
              else if (tx.status === 'TIMBANG_KELUAR') nextTab = 'security';
              else if (tx.status === 'GATE_OUT') nextTab = 'security';

              const ritInfo = resolveTransactionRitInfo(tx, transactions, schedules);
              const poTolerance = getTransactionPoTolerance(tx);
              const poWeightKg = poTolerance.poWeightKg;
              const ritBadgeClass =
                ritInfo.ritNumber === 1
                  ? 'bg-amber-50 text-amber-900 border-amber-300'
                  : ritInfo.ritNumber === 2
                    ? 'bg-sky-50 text-sky-900 border-sky-300'
                    : 'bg-indigo-50 text-indigo-900 border-indigo-300';

              return (
                <div key={tx.id} className="p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-mono-num text-sm font-bold text-white bg-slate-950 px-2.5 py-1 rounded-md border border-slate-700 tracking-wider">
                      {tx.vehiclePlate}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono-num font-bold text-amber-400">
                        {tx.queueNumber}
                      </span>
                      <span className={`px-2 py-0.5 text-[10px] font-semibold rounded border ${badgeStyle}`}>
                        {tx.status}
                      </span>
                    </div>
                  </div>

                  <div className="text-xs space-y-1">
                    <div className="flex justify-between text-slate-200 font-semibold">
                      <span>{tx.driverName}</span>
                      <span className="font-mono-num text-slate-400 text-[11px]">{formatDisplayTicketNumber(tx.ticketNumber)}</span>
                    </div>
                    <div className="text-slate-400 text-[11px] truncate">
                      {tx.supplierName} · <span className="font-mono-num text-slate-300">{tx.poNumber}</span>
                    </div>
                    <div className="text-slate-400 text-[11px] font-mono-num flex flex-wrap gap-x-3 gap-y-0.5">
                      <span>No. SJ: <span className="text-slate-200 font-semibold">{tx.suratJalanNumber || '-'}</span></span>
                      <span>
                        Berat PO:{' '}
                        <span className="text-amber-400 font-semibold">
                          {poWeightKg > 0 ? `${poWeightKg.toLocaleString('id-ID')} kg` : '-'}
                        </span>
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <span className={`px-2 py-0.5 text-[10px] font-bold rounded border font-mono-num ${ritBadgeClass}`}>
                        {ritInfo.ritCategory}
                      </span>
                      <span className="text-[11px] text-slate-600 whitespace-normal break-words">
                        {ritInfo.ritRemarks}
                      </span>
                    </div>
                  </div>

                  {/* 3-metric compact box */}
                  <div className="grid grid-cols-3 gap-2 bg-slate-950/70 p-2.5 rounded-lg border border-slate-800 text-center font-mono-num">
                    <div>
                      <span className="text-[9px] text-slate-500 block uppercase">Berat SJ</span>
                      <span className="text-xs text-slate-300 font-bold block">
                        {tx.suratJalanWeight > 0 ? `${tx.suratJalanWeight.toLocaleString('id-ID')} kg` : '-'}
                      </span>
                      {tx.suratJalanWeight > 0 && (
                        <span className="text-[10px] text-slate-400 block">
                          {(tx.suratJalanWeight / 1000).toFixed(2)} T
                        </span>
                      )}
                    </div>
                    <div>
                      <span className="text-[9px] text-slate-500 block uppercase">Netto Pabrik</span>
                      <span className="text-xs font-bold text-emerald-400">
                        {tx.nettoTons ? `${tx.nettoTons.toFixed(2)} T` : '-'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[9px] text-slate-500 block uppercase">Toleransi (%)</span>
                      <span
                        className={`text-xs font-bold ${
                          !poTolerance.hasValue
                            ? 'text-slate-400'
                            : poTolerance.isExceeded
                              ? 'text-rose-400'
                              : 'text-emerald-400'
                        }`}
                      >
                        {poTolerance.hasValue
                          ? `${poTolerance.pct > 0 ? '+' : ''}${poTolerance.pct.toFixed(2)}%`
                          : '-'}
                      </span>
                    </div>
                  </div>

                  {/* Mobile Actions */}
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[10px] text-slate-400 font-mono-num">
                      {(() => {
                        const wkInfo = getTransactionWeekMeta(tx.gateInTime || tx.suratJalanDate);
                        return (
                          <>
                            Masuk:{' '}
                            {tx.gateInTime
                              ? `${new Date(tx.gateInTime).toLocaleDateString('id-ID', {
                                  day: '2-digit',
                                  month: '2-digit',
                                  year: 'numeric',
                                })} ${new Date(tx.gateInTime).toLocaleTimeString('id-ID', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })} WIB`
                              : '-'}
                            {wkInfo ? ` · Week ${wkInfo.weekNumber}` : ''}
                          </>
                        );
                      })()}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {tx.status !== 'COMPLETED' && tx.status !== 'REJECTED' && (
                        <button
                          type="button"
                          onClick={() => onNavigateToStage(nextTab, tx.id)}
                          className="px-2.5 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs rounded-lg transition-colors whitespace-nowrap shadow-sm"
                        >
                          Proses
                        </button>
                      )}
                      {canEditTransactions && (
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(tx)}
                          className="flex items-center gap-1 px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-sky-400 rounded-lg text-xs font-medium border border-slate-700 transition-colors cursor-pointer"
                          title="Edit Jam & Data Operasional"
                        >
                          <Pencil className="w-3.5 h-3.5 text-sky-600" />
                          <span>Edit</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSelectedTimelineTx(tx)}
                        className="flex items-center gap-1 px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-medium border border-slate-700 transition-colors"
                        title="Lihat Timeline Durasi Waktu"
                      >
                        <Clock className="w-3.5 h-3.5 text-amber-400" />
                        <span>Timeline</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenTicket(tx)}
                        className="flex items-center gap-1 px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-medium border border-slate-700 transition-colors"
                        title="Cetak Tiket Timbang Resmi"
                      >
                        <Printer className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Tiket</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop View: Full Table (Hidden on small mobile screens) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950/80 text-slate-400 border-b border-slate-800 font-semibold uppercase text-[11px]">
              <tr>
                <th className="py-3 px-3">Tgl Kedatangan</th>
                <th className="py-3 px-3 text-center whitespace-nowrap">Week</th>
                <th className="py-3 px-3">No Tiket & Antrean</th>
                <th className="py-3 px-3">No Polisi / Driver</th>
                <th className="py-3 px-3 whitespace-nowrap">Ritase</th>
                <th className="py-3 px-3">PO & Supplier</th>
                <th className="py-3 px-3">No. Surat Jalan (SJ)</th>
                <th className="py-3 px-3 text-right">Berat Surat Jalan</th>
                <th className="py-3 px-3 text-right">Berat PO</th>
                <th className="py-3 px-3 text-right">Gross (kg)</th>
                <th className="py-3 px-3 text-right">Tare (kg)</th>
                <th className="py-3 px-3 text-right">Netto Pabrik</th>
                <th className="py-3 px-3 text-right">Toleransi (%)</th>
                <th className="py-3 px-3">Kualitas QC</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-3">Keterangan</th>
                <th className="py-3 px-3 text-right">Aksi</th>
              </tr>
              {/* Baris Pencarian di Bawah Masing-Masing Header */}
              <tr className="bg-slate-50/90 border-t border-slate-200">
                <th className="px-2 py-2 font-normal normal-case">
                  <div className="relative flex items-center">
                    <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                    <input
                      type="text"
                      value={colDate}
                      onChange={(e) => setColDate(e.target.value)}
                      placeholder="Cari Tgl..."
                      className="w-full min-w-[92px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                    />
                    {colDate && (
                      <button
                        type="button"
                        onClick={() => setColDate('')}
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
                      value={colWeek}
                      onChange={(e) => setColWeek(e.target.value)}
                      placeholder="Cari Week..."
                      className="w-full min-w-[92px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                    />
                    {colWeek && (
                      <button
                        type="button"
                        onClick={() => setColWeek('')}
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
                      value={colTicket}
                      onChange={(e) => setColTicket(e.target.value)}
                      placeholder="Cari Tiket..."
                      className="w-full min-w-[100px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                    />
                    {colTicket && (
                      <button
                        type="button"
                        onClick={() => setColTicket('')}
                        className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                        title="Hapus filter tiket"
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
                      value={colPlateDriver}
                      onChange={(e) => setColPlateDriver(e.target.value)}
                      placeholder="Cari Nopol..."
                      className="w-full min-w-[105px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                    />
                    {colPlateDriver && (
                      <button
                        type="button"
                        onClick={() => setColPlateDriver('')}
                        className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                        title="Hapus filter nopol/driver"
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
                      value={colRitase}
                      onChange={(e) => setColRitase(e.target.value)}
                      placeholder="Cari Ritase..."
                      className="w-full min-w-[92px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                    />
                    {colRitase && (
                      <button
                        type="button"
                        onClick={() => setColRitase('')}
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
                      value={colPoSupplier}
                      onChange={(e) => setColPoSupplier(e.target.value)}
                      placeholder="Cari PO/Supp..."
                      className="w-full min-w-[115px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                    />
                    {colPoSupplier && (
                      <button
                        type="button"
                        onClick={() => setColPoSupplier('')}
                        className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                        title="Hapus filter PO/supplier"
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
                      value={colSj}
                      onChange={(e) => setColSj(e.target.value)}
                      placeholder="Cari No SJ..."
                      className="w-full min-w-[95px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                    />
                    {colSj && (
                      <button
                        type="button"
                        onClick={() => setColSj('')}
                        className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                        title="Hapus filter no. surat jalan"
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
                      value={colSjWeight}
                      onChange={(e) => setColSjWeight(e.target.value)}
                      placeholder="Berat SJ..."
                      className="w-full min-w-[88px] pl-6 pr-4 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                    />
                    {colSjWeight && (
                      <button
                        type="button"
                        onClick={() => setColSjWeight('')}
                        className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                        title="Hapus filter berat surat jalan"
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
                      value={colPoWeight}
                      onChange={(e) => setColPoWeight(e.target.value)}
                      placeholder="Berat PO..."
                      className="w-full min-w-[88px] pl-6 pr-4 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                    />
                    {colPoWeight && (
                      <button
                        type="button"
                        onClick={() => setColPoWeight('')}
                        className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                        title="Hapus filter berat PO"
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
                      value={colGross}
                      onChange={(e) => setColGross(e.target.value)}
                      placeholder="Gross..."
                      className="w-full min-w-[78px] pl-6 pr-4 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                    />
                    {colGross && (
                      <button
                        type="button"
                        onClick={() => setColGross('')}
                        className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                        title="Hapus filter gross"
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
                      value={colTare}
                      onChange={(e) => setColTare(e.target.value)}
                      placeholder="Tare..."
                      className="w-full min-w-[76px] pl-6 pr-4 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                    />
                    {colTare && (
                      <button
                        type="button"
                        onClick={() => setColTare('')}
                        className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                        title="Hapus filter tare"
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
                      value={colNetto}
                      onChange={(e) => setColNetto(e.target.value)}
                      placeholder="Netto..."
                      className="w-full min-w-[82px] pl-6 pr-4 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                    />
                    {colNetto && (
                      <button
                        type="button"
                        onClick={() => setColNetto('')}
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
                      value={colSusut}
                      onChange={(e) => setColSusut(e.target.value)}
                      placeholder="Toleransi..."
                      className="w-full min-w-[86px] pl-6 pr-4 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                    />
                    {colSusut && (
                      <button
                        type="button"
                        onClick={() => setColSusut('')}
                        className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                        title="Hapus filter toleransi"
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
                      value={colQc}
                      onChange={(e) => setColQc(e.target.value)}
                      placeholder="Cari QC..."
                      className="w-full min-w-[90px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                    />
                    {colQc && (
                      <button
                        type="button"
                        onClick={() => setColQc('')}
                        className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                        title="Hapus filter kualitas QC"
                      >
                        ×
                      </button>
                    )}
                  </div>
                </th>

                <th className="px-2 py-2 font-normal normal-case">
                  <select
                    aria-label="Filter Status Kolom"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="w-full min-w-[96px] px-2 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs cursor-pointer"
                  >
                    <option value="ALL">Semua</option>
                    <option value="GATE_IN">GATE_IN</option>
                    <option value="TIMBANG_MASUK">TIMBANG_MASUK</option>
                    <option value="BONGKAR">BONGKAR</option>
                    <option value="TIMBANG_KELUAR">TIMBANG_KELUAR</option>
                    <option value="GATE_OUT">GATE_OUT</option>
                    <option value="COMPLETED">COMPLETED</option>
                  </select>
                </th>

                <th className="px-2 py-2 font-normal normal-case">
                  <div className="relative flex items-center">
                    <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                    <input
                      type="text"
                      value={colRemarks}
                      onChange={(e) => setColRemarks(e.target.value)}
                      placeholder="Cari RIT/Ket..."
                      className="w-full min-w-[115px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                    />
                    {colRemarks && (
                      <button
                        type="button"
                        onClick={() => setColRemarks('')}
                        className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                        title="Hapus filter keterangan"
                      >
                        ×
                      </button>
                    )}
                  </div>
                </th>

                <th className="px-2 py-2 text-right font-normal normal-case">
                  <button
                    type="button"
                    disabled={!isAnyColumnFilterActive && !supplierFilter}
                    onClick={() => {
                      handleResetColumnFilters();
                      setSupplierFilter('');
                    }}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-semibold transition-colors ${
                      isAnyColumnFilterActive || supplierFilter
                        ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-300 cursor-pointer'
                        : 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                    }`}
                    title="Reset seluruh kolom pencarian & filter"
                  >
                    <X className="w-3 h-3" />
                    <span>Reset</span>
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 text-slate-300">
              {filteredTransactions.length === 0 ? (
                <tr>
                  <td colSpan={17} className="py-8 text-center text-slate-500">
                    Tidak ada transaksi yang cocok dengan filter pencarian.
                  </td>
                </tr>
              ) : (
                paginatedTransactions.map((tx) => {
                  let badgeStyle = 'text-slate-400 bg-slate-800 border-slate-700';
                  if (tx.status === 'COMPLETED') badgeStyle = 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30';
                  else if (tx.status === 'GATE_IN') badgeStyle = 'text-blue-400 bg-blue-500/10 border-blue-500/30';
                  else if (tx.status === 'TIMBANG_MASUK') badgeStyle = 'text-amber-400 bg-amber-500/10 border-amber-500/30';
                  else if (tx.status === 'QC_CHECK') badgeStyle = 'text-indigo-400 bg-indigo-500/10 border-indigo-500/30';
                  else if (tx.status === 'BONGKAR') badgeStyle = 'text-sky-400 bg-sky-500/10 border-sky-500/30';
                  else if (tx.status === 'TIMBANG_KELUAR') badgeStyle = 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30';
                  else if (tx.status === 'GATE_OUT') badgeStyle = 'text-rose-400 bg-rose-500/10 border-rose-500/30';

                  let nextTab: ActiveTab = 'weigh-in';
                  if (tx.status === 'GATE_IN') nextTab = 'weigh-in';
                  else if (tx.status === 'TIMBANG_MASUK') nextTab = 'unloading';
                  else if (tx.status === 'QC_CHECK') nextTab = 'unloading';
                  else if (tx.status === 'BONGKAR') nextTab = 'weigh-out';
                  else if (tx.status === 'TIMBANG_KELUAR') nextTab = 'security';
                  else if (tx.status === 'GATE_OUT') nextTab = 'security';

                  const ritInfo = resolveTransactionRitInfo(tx, transactions, schedules);
                  const poTolerance = getTransactionPoTolerance(tx);
                  const poWeightKg = poTolerance.poWeightKg;
                  const ritBadgeClass =
                    ritInfo.ritNumber === 1
                      ? 'bg-amber-50 text-amber-900 border-amber-300'
                      : ritInfo.ritNumber === 2
                        ? 'bg-sky-50 text-sky-900 border-sky-300'
                        : 'bg-indigo-50 text-indigo-900 border-indigo-300';

                  return (
                    <tr key={tx.id} className="hover:bg-slate-800/40 transition-colors">
                      <td className="py-3 px-3 font-mono-num whitespace-nowrap">
                        <div className="font-bold text-slate-200">
                          {tx.gateInTime
                            ? new Date(tx.gateInTime).toLocaleDateString('id-ID', {
                                day: '2-digit',
                                month: '2-digit',
                                year: 'numeric',
                              })
                            : '-'}
                        </div>
                        <div className="text-[11px] text-amber-400 font-semibold">
                          {tx.gateInTime
                            ? `${new Date(tx.gateInTime).toLocaleTimeString('id-ID', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })} WIB`
                            : '-'}
                        </div>
                      </td>

                      <td className="py-3 px-3 font-mono-num text-center whitespace-nowrap">
                        {(() => {
                          const wkInfo = getTransactionWeekMeta(tx.gateInTime || tx.suratJalanDate);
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

                      <td className="py-3 px-3 font-mono-num">
                        <div className="font-bold text-slate-200">{formatDisplayTicketNumber(tx.ticketNumber)}</div>
                        <div className="text-[11px] text-amber-400 font-semibold">{tx.queueNumber}</div>
                      </td>

                      <td className="py-3 px-3">
                        <span className="font-mono-num font-bold text-white bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
                          {tx.vehiclePlate}
                        </span>
                        <div className="text-[11px] text-slate-300 font-medium mt-0.5">{tx.driverName}</div>
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 text-[11px] font-bold rounded border font-mono-num ${ritBadgeClass}`}
                          title={ritInfo.ritRemarks}
                        >
                          {ritInfo.ritCategory}
                        </span>
                      </td>

                      <td className="py-3 px-3">
                        <div className="font-mono-num font-semibold text-amber-400">{tx.poNumber}</div>
                        <div className="text-[11px] text-slate-400 truncate max-w-[130px]">{tx.supplierName}</div>
                      </td>

                      <td className="py-3 px-3 font-mono-num">
                        <div className="text-slate-300 font-medium">{tx.suratJalanNumber || '-'}</div>
                      </td>

                      <td className="py-3 px-3 text-right font-mono-num whitespace-nowrap">
                        {tx.suratJalanWeight > 0 ? (
                          <div>
                            <span className="text-slate-200 font-semibold">
                              {tx.suratJalanWeight.toLocaleString('id-ID')} kg
                            </span>
                            <div className="text-[11px] text-slate-400">
                              {(tx.suratJalanWeight / 1000).toFixed(2)} Ton
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-600">-</span>
                        )}
                      </td>

                      <td className="py-3 px-3 text-right font-mono-num whitespace-nowrap">
                        {poWeightKg > 0 ? (
                          <div>
                            <span className="text-amber-400 font-semibold">
                              {poWeightKg.toLocaleString('id-ID')} kg
                            </span>
                            <div className="text-[11px] text-slate-400">
                              {(poWeightKg / 1000).toLocaleString('id-ID', {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}{' '}
                              Ton
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-600">-</span>
                        )}
                      </td>

                      <td className="py-3 px-3 text-right font-mono-num">
                        {tx.grossWeight > 0 ? (
                          <span className="text-slate-200 font-semibold">{tx.grossWeight.toLocaleString('id-ID')}</span>
                        ) : (
                          <span className="text-slate-600">-</span>
                        )}
                      </td>

                      <td className="py-3 px-3 text-right font-mono-num">
                        {tx.tareWeight > 0 ? (
                          <span className="text-slate-200 font-semibold">{tx.tareWeight.toLocaleString('id-ID')}</span>
                        ) : (
                          <span className="text-slate-600">-</span>
                        )}
                      </td>

                      <td className="py-3 px-3 text-right font-mono-num">
                        {tx.nettoWeight > 0 ? (
                          <div>
                            <span className="font-bold text-emerald-400">{tx.nettoWeight.toLocaleString('id-ID')} kg</span>
                            <div className="text-[11px] text-slate-400">{tx.nettoTons.toFixed(2)} Ton</div>
                          </div>
                        ) : (
                          <span className="text-slate-600">-</span>
                        )}
                      </td>

                      <td className="py-3 px-3 text-right font-mono-num whitespace-nowrap">
                        {poTolerance.hasValue ? (
                          <div
                            title={`Netto Pabrik (${tx.nettoWeight.toLocaleString('id-ID')} kg) vs Berat PO (${poTolerance.poWeightKg.toLocaleString('id-ID')} kg) · Selisih: ${poTolerance.diffKg > 0 ? '+' : ''}${poTolerance.diffKg.toLocaleString('id-ID')} kg (Batas ±${poTolerance.toleranceLimit}%)`}
                          >
                            <span
                              className={`font-semibold ${
                                poTolerance.isExceeded ? 'text-rose-400' : 'text-emerald-400'
                              }`}
                            >
                              {poTolerance.pct > 0 ? '+' : ''}
                              {poTolerance.pct.toFixed(2)}%
                            </span>
                            <div className="text-[10px] text-slate-400">
                              {poTolerance.diffKg > 0 ? '+' : ''}
                              {poTolerance.diffKg.toLocaleString('id-ID')} kg
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-600">-</span>
                        )}
                      </td>

                      <td className="py-3 px-3">
                        {tx.labResults?.calorieGAR ? (
                          <div className="text-[11px] font-mono-num">
                            <span className="font-semibold text-slate-200">{tx.labResults.calorieGAR} kcal · TM {Number(tx.labResults.totalMoisture).toFixed(1)}%</span>
                            <span className="text-[10px] text-emerald-400 block">{tx.qcStatus} {tx.visualAssessment?.moistureVisual ? `· Visual ${tx.visualAssessment.moistureVisual}` : ''}</span>
                          </div>
                        ) : (Boolean(tx.weighOutTime) || tx.status === 'GATE_OUT' || tx.status === 'COMPLETED') ? (
                          <button
                            type="button"
                            onClick={() => onNavigateToStage('qc', tx.id)}
                            className="text-[11px] text-amber-400 hover:text-amber-300 font-semibold underline text-left cursor-pointer"
                            title="Update hasil uji lab QC-PA (diluar alur operasional)"
                          >
                            Menunggu PIC QC
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-500">Pasca Timbang Out</span>
                        )}
                      </td>

                      <td className="py-3 px-3">
                        <span className={`inline-block px-2 py-0.5 text-[10px] font-semibold rounded border ${badgeStyle}`}>
                          {tx.status}
                        </span>
                      </td>

                      <td className="py-3 px-3 min-w-[165px] max-w-[230px]">
                        <div className="space-y-1">
                          <span className={`inline-block px-2 py-0.5 text-[10px] font-bold rounded border font-mono-num ${ritBadgeClass}`}>
                            {ritInfo.ritCategory}
                          </span>
                          <div className="text-[11px] text-slate-700 font-medium whitespace-normal break-words leading-snug">
                            {ritInfo.ritRemarks}
                          </div>
                          {tx.securityNotes && (
                            <div className="text-[10px] text-slate-500 whitespace-normal break-words leading-snug">
                              Catatan: {tx.securityNotes}
                            </div>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {tx.status !== 'COMPLETED' && tx.status !== 'REJECTED' && (
                            <button
                              type="button"
                              onClick={() => onNavigateToStage(nextTab, tx.id)}
                              className="px-2 py-1 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-[11px] rounded transition-colors whitespace-nowrap"
                              title="Lanjutkan ke stasiun berikutnya"
                            >
                              Proses
                            </button>
                          )}

                          {canEditTransactions && (
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(tx)}
                              className="p-1.5 bg-slate-800 hover:bg-slate-700 text-sky-600 hover:text-sky-700 rounded border border-slate-700 transition-colors cursor-pointer"
                              title="Edit Jam & Data Operasional"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setSelectedTimelineTx(tx)}
                            className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-amber-400 rounded border border-slate-700 transition-colors"
                            title="Lihat Timeline Durasi Waktu"
                          >
                            <Clock className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => onOpenTicket(tx)}
                            className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded border border-slate-700 transition-colors"
                            title="Cetak Tiket Timbang Resmi"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar Riwayat Operasional Batubara (Maks 10 per halaman) */}
        {sortedTransactions.length > 0 && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-3 bg-slate-950/90 border-t border-slate-800 text-xs">
            <div className="text-slate-400 font-medium">
              Menampilkan <span className="font-bold text-slate-200 font-mono-num">{startIndex + 1}</span> - <span className="font-bold text-slate-200 font-mono-num">{endIndex}</span> dari <span className="font-bold text-slate-200 font-mono-num">{sortedTransactions.length}</span> transaksi
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={safeCurrentPage <= 1}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                  safeCurrentPage <= 1
                    ? 'opacity-40 cursor-not-allowed bg-slate-900 text-slate-500 border-slate-800'
                    : 'bg-slate-900 hover:bg-slate-800 text-slate-200 border-slate-700 cursor-pointer shadow-2xs'
                }`}
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Sebelumnya</span>
              </button>

              <div className="flex items-center gap-1">
                {Array.from({ length: totalPages }, (_, idx) => idx + 1).map((pageNum) => {
                  if (
                    totalPages > 7 &&
                    pageNum !== 1 &&
                    pageNum !== totalPages &&
                    Math.abs(pageNum - safeCurrentPage) > 1
                  ) {
                    if (pageNum === 2 || pageNum === totalPages - 1) {
                      return <span key={pageNum} className="px-1 text-slate-500 font-mono-num">...</span>;
                    }
                    return null;
                  }

                  const isActive = pageNum === safeCurrentPage;
                  return (
                    <button
                      key={pageNum}
                      type="button"
                      onClick={() => setCurrentPage(pageNum)}
                      className={`w-7 h-7 flex items-center justify-center rounded-lg text-xs font-bold font-mono-num transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-amber-500 text-slate-950 border border-amber-500 shadow-2xs'
                          : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700'
                      }`}
                    >
                      {pageNum}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={safeCurrentPage >= totalPages}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                  safeCurrentPage >= totalPages
                    ? 'opacity-40 cursor-not-allowed bg-slate-900 text-slate-500 border-slate-800'
                    : 'bg-slate-900 hover:bg-slate-800 text-slate-200 border-slate-700 cursor-pointer shadow-2xs'
                }`}
              >
                <span>Selanjutnya</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {selectedTimelineTx && (
        <TransactionTimelineModal
          transaction={selectedTimelineTx}
          onClose={() => setSelectedTimelineTx(null)}
        />
      )}

      {/* Modal Edit Data & Jam Riwayat Operasional Batubara */}
      {editingTx && editForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto">
          <div
            role="dialog"
            aria-modal="true"
            className="bg-white border border-slate-300 rounded-2xl max-w-5xl w-full p-4 sm:p-6 shadow-2xl my-4 sm:my-8 max-h-[92vh] overflow-y-auto text-slate-900"
          >
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 mb-4 gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex flex-wrap items-center gap-2">
                  <Pencil className="w-4 h-4 text-sky-600 shrink-0" />
                  <span>Edit Riwayat Operasional Penerimaan Batubara</span>
                  <span className="font-mono-num text-xs font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300">
                    {editingTx.vehiclePlate} · {formatDisplayTicketNumber(editingTx.ticketNumber)}
                  </span>
                </h3>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Revisi tanggal, jam input operasional (WIB), petugas / team security, keterangan tahapan, data surat jalan, maupun berat timbangan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingTx(null);
                  setEditForm(null);
                }}
                className="text-slate-500 hover:text-slate-900 p-1 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form noValidate onSubmit={handleSaveEdit} className="space-y-5">
              {editError && (
                <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl text-xs font-semibold text-rose-900 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{editError}</span>
                </div>
              )}
              {/* Section 1: Data Armada, Driver & Surat Jalan */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                  1. Data Armada, Pengemudi & Surat Jalan
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-900 mb-1">
                      Nomor Polisi (Nopol) *
                    </label>
                    <input
                      type="text"
                      required
                      value={editForm.vehiclePlate}
                      onChange={(e) => setEditForm({ ...editForm, vehiclePlate: e.target.value })}
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-xs text-slate-900 font-mono font-bold uppercase focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-900 mb-1">
                      Nama Driver *
                    </label>
                    <input
                      type="text"
                      required
                      value={editForm.driverName}
                      onChange={(e) => setEditForm({ ...editForm, driverName: e.target.value })}
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-900 mb-1">
                      No HP Driver
                    </label>
                    <input
                      type="text"
                      value={editForm.driverPhone}
                      onChange={(e) => setEditForm({ ...editForm, driverPhone: e.target.value })}
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-xs text-slate-900 font-mono-num focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-900 mb-1">
                      Transporter / Angkutan
                    </label>
                    <input
                      type="text"
                      value={editForm.transporterName}
                      onChange={(e) => setEditForm({ ...editForm, transporterName: e.target.value })}
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-900 mb-1">
                      No. Surat Jalan *
                    </label>
                    <input
                      type="text"
                      required
                      value={editForm.suratJalanNumber}
                      onChange={(e) => setEditForm({ ...editForm, suratJalanNumber: e.target.value })}
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-xs text-slate-900 font-mono-num focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-900 mb-1">
                      Berat Surat Jalan (Kg) *
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={editForm.suratJalanWeight}
                      onChange={(e) => setEditForm({ ...editForm, suratJalanWeight: e.target.value })}
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-xs text-slate-900 font-mono-num focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-900 mb-1">
                      Kondisi Terpal
                    </label>
                    <select
                      value={editForm.tarpCondition}
                      onChange={(e) => setEditForm({ ...editForm, tarpCondition: e.target.value as any })}
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-amber-500"
                    >
                      <option value="BAIK_RAPAT">Baik, Rapat, Tidak Ada Bocor</option>
                      <option value="RUSAK_ROBEK">Ada Robekan / Kurang Rapat</option>
                      <option value="TANPA_TERPAL">Tanpa Terpal (Peringatan Khusus)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-900 mb-1">
                      Catatan Pos Security
                    </label>
                    <input
                      type="text"
                      value={editForm.securityNotes}
                      onChange={(e) => setEditForm({ ...editForm, securityNotes: e.target.value })}
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-900 mb-1">
                      Kategori RIT Pengiriman
                    </label>
                    <select
                      value={editForm.ritCategory}
                      onChange={(e) => {
                        const nextCat = e.target.value;
                        const numMatch = nextCat.match(/\d+/);
                        const nextNum = numMatch ? numMatch[0] : '';
                        const isAutoRemarks =
                          !editForm.ritRemarks.trim() ||
                          /^PENGIRIMAN BATUBARA RIT KE-\d+$/i.test(editForm.ritRemarks.trim());
                        setEditForm({
                          ...editForm,
                          ritCategory: nextCat,
                          ritRemarks:
                            isAutoRemarks && nextNum
                              ? `PENGIRIMAN BATUBARA RIT KE-${nextNum}`
                              : editForm.ritRemarks,
                        });
                      }}
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-xs text-slate-900 font-bold focus:outline-none focus:border-amber-500"
                    >
                      {Array.from({ length: 20 }, (_, idx) => `RIT ${idx + 1}`).map((ritOpt) => (
                        <option key={ritOpt} value={ritOpt}>
                          {ritOpt}
                        </option>
                      ))}
                      {!/^RIT \d+$/i.test(editForm.ritCategory) && editForm.ritCategory && (
                        <option value={editForm.ritCategory}>{editForm.ritCategory}</option>
                      )}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-900 mb-1">
                      Keterangan Identitas Pengiriman RIT
                    </label>
                    <input
                      type="text"
                      value={editForm.ritRemarks}
                      onChange={(e) => setEditForm({ ...editForm, ritRemarks: e.target.value })}
                      placeholder="Contoh: PENGIRIMAN BATUBARA RIT KE-1"
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>
              </div>

              {/* Section 2: Edit Input Tanggal & Jam Operasional */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-amber-600" />
                    <span>2. Edit Input Tanggal & Jam Tahapan Operasional (WIB)</span>
                  </h4>
                  {(() => {
                    const gInIso = combineDateAndTimeToIso(editForm.gateInDate, editForm.gateInTime, editingTx.gateInTime);
                    const gOutIso =
                      combineDateAndTimeToIso(editForm.gateOutDate, editForm.gateOutTime, editingTx.gateOutTime) ||
                      combineDateAndTimeToIso(editForm.weighOutDate, editForm.weighOutTime, editingTx.weighOutTime);
                    const dur = gInIso ? calculateDuration(gInIso, gOutIso) : null;
                    return dur ? (
                      <span className="text-[11px] font-mono-num font-bold text-amber-800 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded">
                        Estimasi Durasi: {dur.text}
                      </span>
                    ) : null;
                  })()}
                </div>

                <div className="hidden lg:grid lg:grid-cols-12 gap-2 px-2.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                  <div className="lg:col-span-3">Tahapan Operasional</div>
                  <div className="lg:col-span-2">Tanggal</div>
                  <div className="lg:col-span-2">Jam (WIB)</div>
                  <div className="lg:col-span-2">Team / Petugas</div>
                  <div className="lg:col-span-3">Keterangan</div>
                </div>

                <div className="space-y-2.5">
                  {(
                    [
                      {
                        label: '1. Gate In (Pos Security Masuk)',
                        dateKey: 'gateInDate' as const,
                        timeKey: 'gateInTime' as const,
                        officerKey: 'securityOfficer' as const,
                        officerPlaceholder: 'Nama team security...',
                        notesKey: 'securityNotes' as const,
                        notesPlaceholder: 'Keterangan Pos Security / Gate In...',
                        required: true,
                      },
                      {
                        label: '2. Timbang Masuk (Gross)',
                        dateKey: 'weighInDate' as const,
                        timeKey: 'weighInTime' as const,
                        officerKey: 'weighInOperator' as const,
                        officerPlaceholder: 'Nama operator timbang masuk...',
                        notesKey: 'weighInNotes' as const,
                        notesPlaceholder: 'Keterangan timbang masuk...',
                        required: false,
                      },
                      {
                        label: '3. Selesai Bongkar Stockpile',
                        dateKey: 'unloadingDate' as const,
                        timeKey: 'unloadingTime' as const,
                        officerKey: 'unloadingChecker' as const,
                        officerPlaceholder: 'Nama operator bongkar...',
                        notesKey: 'unloadingNotes' as const,
                        notesPlaceholder: 'Keterangan bongkar stockpile...',
                        required: false,
                      },
                      {
                        label: '4. Timbang Keluar (Tare)',
                        dateKey: 'weighOutDate' as const,
                        timeKey: 'weighOutTime' as const,
                        officerKey: 'weighOutOperator' as const,
                        officerPlaceholder: 'Nama operator timbang keluar...',
                        notesKey: 'weighOutNotes' as const,
                        notesPlaceholder: 'Keterangan timbang keluar...',
                        required: false,
                      },
                      {
                        label: '5. Gate Out (Keluar Gerbang)',
                        dateKey: 'gateOutDate' as const,
                        timeKey: 'gateOutTime' as const,
                        officerKey: 'gateOutOfficer' as const,
                        officerPlaceholder: 'Nama petugas posko gate out...',
                        notesKey: 'gateOutNotes' as const,
                        notesPlaceholder: 'Keterangan Gate Out...',
                        required: false,
                      },
                    ] as const
                  ).map((stage) => (
                    <div
                      key={stage.label}
                      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2 items-center bg-white p-2.5 rounded-lg border border-slate-200"
                    >
                      <div className="sm:col-span-2 lg:col-span-3 text-xs font-bold text-slate-900">
                        {stage.label} {stage.required && <span className="text-rose-600">*</span>}
                      </div>

                      <div className="lg:col-span-2 relative flex items-center">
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
                          className="absolute left-2 text-amber-600 hover:text-amber-700 p-0.5 rounded cursor-pointer z-10"
                          title="Pilih tanggal sistem"
                        >
                          <Calendar className="w-3.5 h-3.5" />
                        </button>
                        <input
                          type="date"
                          required={stage.required}
                          value={editForm[stage.dateKey]}
                          onChange={(e) => setEditForm({ ...editForm, [stage.dateKey]: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded pl-7 pr-2 py-1.5 text-xs text-slate-900 font-mono-num focus:outline-none focus:border-amber-500"
                          style={{ colorScheme: 'light' }}
                        />
                      </div>

                      <div className="lg:col-span-2 relative flex items-center">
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
                          className="absolute left-2 text-amber-600 hover:text-amber-700 p-0.5 rounded cursor-pointer z-10"
                          title="Pilih jam sistem"
                        >
                          <Clock className="w-3.5 h-3.5" />
                        </button>
                        <input
                          type="time"
                          required={stage.required}
                          value={editForm[stage.timeKey]}
                          onChange={(e) => setEditForm({ ...editForm, [stage.timeKey]: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded pl-7 pr-1.5 py-1.5 text-xs text-slate-900 font-mono-num font-semibold focus:outline-none focus:border-amber-500"
                          style={{ colorScheme: 'light' }}
                        />
                      </div>

                      <div className="lg:col-span-2">
                        <input
                          type="text"
                          aria-label={`Petugas ${stage.label}`}
                          placeholder={stage.officerPlaceholder}
                          value={editForm[stage.officerKey]}
                          onChange={(e) => setEditForm({ ...editForm, [stage.officerKey]: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded px-2.5 py-1.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-amber-500"
                        />
                      </div>

                      <div className="lg:col-span-3">
                        <input
                          type="text"
                          aria-label={`Keterangan ${stage.label}`}
                          placeholder={stage.notesPlaceholder}
                          value={editForm[stage.notesKey]}
                          onChange={(e) => setEditForm({ ...editForm, [stage.notesKey]: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded px-2.5 py-1.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-amber-500"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Section 3: Data Timbangan & Stockpile */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                  3. Data Timbangan & Lokasi Stockpile
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-900 mb-1">
                      Gross Timbang Masuk (Kg)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={editForm.grossWeight}
                      onChange={(e) => setEditForm({ ...editForm, grossWeight: e.target.value })}
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-xs text-slate-900 font-mono-num focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-900 mb-1">
                      Tare Timbang Keluar (Kg)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={editForm.tareWeight}
                      onChange={(e) => setEditForm({ ...editForm, tareWeight: e.target.value })}
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-xs text-slate-900 font-mono-num focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-900 mb-1">
                      Stockpile Alokasi / Bongkar
                    </label>
                    <input
                      type="text"
                      value={editForm.assignedStockpile}
                      onChange={(e) => setEditForm({ ...editForm, assignedStockpile: e.target.value })}
                      placeholder="Contoh: Gudang Batubara"
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                {Number(editForm.grossWeight) > 0 && Number(editForm.tareWeight) > 0 && (
                  <div className="flex flex-wrap items-center gap-4 text-xs bg-emerald-50 border border-emerald-200 rounded-lg p-2.5 font-mono-num">
                    <span className="text-slate-700">
                      Netto Kalkulasi:{' '}
                      <strong className="text-emerald-800">
                        {Math.max(0, Number(editForm.grossWeight) - Number(editForm.tareWeight)).toLocaleString('id-ID')} kg (
                        {(Math.max(0, Number(editForm.grossWeight) - Number(editForm.tareWeight)) / 1000).toFixed(2)} Ton)
                      </strong>
                    </span>
                    {Number(editForm.suratJalanWeight) > 0 && (
                      <span className="text-slate-700">
                        Selisih vs SJ:{' '}
                        <strong className="text-amber-800">
                          {(
                            ((Math.max(0, Number(editForm.grossWeight) - Number(editForm.tareWeight)) -
                              Number(editForm.suratJalanWeight)) /
                              Number(editForm.suratJalanWeight)) *
                            100
                          ).toFixed(2)}
                          %
                        </strong>
                      </span>
                    )}
                  </div>
                )}
              </div>

              {editError && (
                <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl text-xs font-semibold text-rose-900 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{editError}</span>
                </div>
              )}

              {/* Footer */}
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setEditingTx(null);
                    setEditForm(null);
                  }}
                  className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex items-center gap-1.5 px-5 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs rounded-lg transition-colors shadow-sm cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>Simpan Perubahan</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
