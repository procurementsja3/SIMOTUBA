import React, { useState, useMemo, useEffect } from 'react';
import { 
  BarChart3, 
  Calendar, 
  TrendingUp, 
  Scale, 
  Truck, 
  Download, 
  Filter, 
  CheckCircle2, 
  Clock,
  Layers,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  PlusCircle,
  FileSpreadsheet,
  Building2
} from 'lucide-react';
import { ArrivalSchedule, CoalTransaction, PurchaseOrder, ActiveTab } from '../types/coal';
import { downloadCsvFile } from '../utils/csvUtils';
import { normalizeSupplierName } from '../utils/supplierUtils';

export type HistoricalPeriodType = 'MINGGUAN' | 'BULANAN' | 'TAHUNAN';

interface HistoricalGroup {
  id: string;
  periodKey: string;
  label: string;
  shortLabel: string;
  dateRange: string;
  sortTimestamp: number;
  truckCount: number;
  completedTrucks: number;
  inProgressTrucks: number;
  nettoTons: number;
  targetTons: number;
  avgCalorieGAR: number | null;
  avgTotalMoisture: number | null;
  avgShrinkagePct: number | null;
  primarySupplier: string;
  poNumbers: string[];
  vendors: Array<{
    vendorName: string;
    truckCount: number;
    nettoTons: number;
    scheduledRits: number;
    poNumbers: string[];
    remainingQuotaKg: number;
    quotaStatus: 'CLOSE' | 'BERJALAN' | null;
  }>;
  isCurrent?: boolean;
  isPeriodPast?: boolean;
}

interface VendorRitaseBreakdown {
  vendorName: string;
  totalReceivedRits: number;
  completedRits: number;
  inProcessRits: number;
  totalScheduledRits: number;
  awaitingArrivalRits: number;
  onProgressTotalRits: number;
  nettoTons: number;
  avgTonsPerRit: number;
  poNumbers: string[];
}

interface CoalReceivingHistoricalSectionProps {
  transactions: CoalTransaction[];
  purchaseOrders: PurchaseOrder[];
  schedules?: ArrivalSchedule[];
  onNavigate?: (tab: ActiveTab, filterId?: string) => void;
}

const MONTH_NAMES = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

const MONTH_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
  'Jul', 'Agt', 'Sep', 'Okt', 'Nov', 'Des'
];

const MIN_PO_ACTIVE_QUOTA_KG = 33000; // Minimal 33.000 Kg (33 Ton / 1 Rit) dianggap kuota PO masih berjalan

// Timezone-safe date parser (prevents YYYY-MM-DD from shifting into prior ISO week on UTC-negative clients)
const parseSafePeriodDate = (rawStr?: string): Date => {
  if (!rawStr) return new Date();
  const trimmed = rawStr.trim();
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnlyMatch) {
    const [, y, m, d] = dateOnlyMatch;
    return new Date(Number(y), Number(m) - 1, Number(d), 12, 0, 0);
  }
  const parsed = new Date(trimmed);
  return isNaN(parsed.getTime()) ? new Date() : parsed;
};

// Helper to calculate ISO Week number and Monday date
const getISOWeekDetails = (d: Date) => {
  const target = new Date(d.valueOf());
  const dayNr = (d.getDay() + 6) % 7; // Monday = 0
  target.setDate(target.getDate() - dayNr + 3);
  const isoYear = target.getFullYear();
  const firstThursday = target.valueOf();
  target.setMonth(0, 1);
  if (target.getDay() !== 4) {
    target.setMonth(0, 1 + ((4 - target.getDay()) + 7) % 7);
  }
  const weekNumber = 1 + Math.ceil((firstThursday - target.valueOf()) / 604800000);
  
  // Find Monday and Sunday of this week
  const monday = new Date(d);
  const diffToMonday = (d.getDay() === 0 ? -6 : 1) - d.getDay();
  monday.setDate(d.getDate() + diffToMonday);
  monday.setHours(0, 0, 0, 0);

  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  sunday.setHours(23, 59, 59, 999);

  const pad = (n: number) => String(n).padStart(2, '0');
  const rangeStr = `${pad(monday.getDate())}/${pad(monday.getMonth() + 1)} - ${pad(sunday.getDate())}/${pad(sunday.getMonth() + 1)}/${sunday.getFullYear()}`;

  return { isoYear, weekNumber, monday, sunday, rangeStr };
};

// Helper to extract reliable net ton from transaction
const getTransactionNettoTon = (tx: CoalTransaction): number => {
  if (typeof tx.nettoTons === 'number' && tx.nettoTons > 0) return tx.nettoTons;
  if (typeof tx.nettoWeight === 'number' && tx.nettoWeight > 0) return tx.nettoWeight / 1000;
  if (typeof tx.grossWeight === 'number' && typeof tx.tareWeight === 'number' && tx.grossWeight > tx.tareWeight) {
    return (tx.grossWeight - tx.tareWeight) / 1000;
  }
  if (typeof tx.suratJalanWeight === 'number' && tx.suratJalanWeight > 0) {
    return tx.suratJalanWeight / 1000;
  }
  return 0;
};

export const CoalReceivingHistoricalSection: React.FC<CoalReceivingHistoricalSectionProps> = ({
  transactions,
  purchaseOrders,
  schedules = [],
  onNavigate,
}) => {
  // Period dropdown list state: Mingguan, Bulanan, Tahunan
  const [periodType, setPeriodType] = useState<HistoricalPeriodType>('MINGGUAN');
  const [selectedSupplierFilter, setSelectedSupplierFilter] = useState<string>('ALL');
  const [isRitasePopupOpen, setIsRitasePopupOpen] = useState<boolean>(false);
  const [isReceivingTableOpen, setIsReceivingTableOpen] = useState<boolean>(false);

  // Available distinct suppliers from real transactions
  const availableSuppliers = useMemo(() => {
    const set = new Set<string>();
    transactions.forEach((tx) => {
      const normalized = normalizeSupplierName(tx.supplierName);
      if (normalized) {
        set.add(normalized);
      }
    });
    return Array.from(set);
  }, [transactions]);

  // Filter transactions by supplier if selected
  const filteredTransactions = useMemo(() => {
    if (selectedSupplierFilter === 'ALL') return transactions;
    return transactions.filter(
      (tx) => normalizeSupplierName(tx.supplierName) === selectedSupplierFilter
    );
  }, [transactions, selectedSupplierFilter]);

  // Pre-compute each PO's remaining quota status across all real transactions
  const poQuotaMeta = useMemo(() => {
    const byId = new Map<
      string,
      { po: PurchaseOrder; remainingKg: number; isQuotaClosed: boolean }
    >();
    const byNumber = new Map<
      string,
      Array<{ po: PurchaseOrder; remainingKg: number; isQuotaClosed: boolean }>
    >();
    const bySupplier = new Map<
      string,
      Array<{ po: PurchaseOrder; remainingKg: number; isQuotaClosed: boolean }>
    >();

    purchaseOrders.forEach((po) => {
      const targetKg = Math.max(0, Number(po.targetTonnage || 0));
      const normPoNum = (po.poNumber || '').trim().toUpperCase();
      const normPoSup = normalizeSupplierName(po.supplierName).toUpperCase();

      let matchedNettoCount = 0;
      let totalNettoKg = 0;
      transactions.forEach((tx) => {
        if (tx.status === 'REJECTED') return;
        const samePo =
          (po.id && tx.poId === po.id) ||
          (Boolean(normPoNum) &&
            (tx.poNumber || '').trim().toUpperCase() === normPoNum &&
            (!normPoSup ||
              !tx.supplierName ||
              normalizeSupplierName(tx.supplierName).toUpperCase() === normPoSup));
        if (!samePo) return;
        const nettoKg = Math.round(getTransactionNettoTon(tx) * 1000);
        if (nettoKg > 0) {
          matchedNettoCount += 1;
          totalNettoKg += nettoKg;
        }
      });

      const actualReceivedKg =
        matchedNettoCount > 0 ? totalNettoKg : Math.max(0, Number(po.receivedTonnage || 0));
      const remainingKg = Math.max(0, targetKg - actualReceivedKg);
      const isQuotaClosed =
        po.status === 'CLOSED' || (targetKg > 0 && remainingKg < MIN_PO_ACTIVE_QUOTA_KG);

      const meta = { po, remainingKg, isQuotaClosed };
      if (po.id) byId.set(po.id, meta);
      if (normPoNum) {
        const list = byNumber.get(normPoNum) || [];
        list.push(meta);
        byNumber.set(normPoNum, list);
      }
      if (normPoSup) {
        const list = bySupplier.get(normPoSup) || [];
        list.push(meta);
        bySupplier.set(normPoSup, list);
      }
    });

    return { byId, byNumber, bySupplier };
  }, [purchaseOrders, transactions]);

  // Aggregate ONLY real created transactions into period groups (enriched with scheduled PO vendors in the same period)
  const historicalData: HistoricalGroup[] = useMemo(() => {
    if (filteredTransactions.length === 0) return [];

    const getPeriodInfo = (rawDateStr?: string) => {
      const validDate = parseSafePeriodDate(rawDateStr);
      const yr = validDate.getFullYear();
      const mth = validDate.getMonth();

      if (periodType === 'MINGGUAN') {
        const { isoYear, weekNumber, monday, sunday, rangeStr } = getISOWeekDetails(validDate);
        return {
          key: `${isoYear}-W${String(weekNumber).padStart(2, '0')}`,
          label: `Minggu ${weekNumber} (${rangeStr})`,
          shortLabel: `W-${weekNumber} (${MONTH_SHORT[mth]})`,
          dateRange: rangeStr,
          sortTimestamp: monday.getTime(),
          endTimestamp: sunday.getTime(),
        };
      }
      if (periodType === 'BULANAN') {
        const lastDay = new Date(yr, mth + 1, 0).getDate();
        return {
          key: `${yr}-${String(mth + 1).padStart(2, '0')}`,
          label: `${MONTH_NAMES[mth]} ${yr}`,
          shortLabel: `${MONTH_SHORT[mth]} '${String(yr).slice(-2)}`,
          dateRange: `01/${String(mth + 1).padStart(2, '0')} - ${lastDay}/${String(mth + 1).padStart(2, '0')}/${yr}`,
          sortTimestamp: new Date(yr, mth, 1).getTime(),
          endTimestamp: new Date(yr, mth + 1, 0, 23, 59, 59, 999).getTime(),
        };
      }
      return {
        key: `${yr}`,
        label: `Tahun ${yr}`,
        shortLabel: `Thn ${yr}`,
        dateRange: `01/01/${yr} - 31/12/${yr}`,
        sortTimestamp: new Date(yr, 0, 1).getTime(),
        endTimestamp: new Date(yr, 11, 31, 23, 59, 59, 999).getTime(),
      };
    };

    const groupsMap = new Map<string, {
      periodKey: string;
      label: string;
      shortLabel: string;
      dateRange: string;
      sortTimestamp: number;
      endTimestamp: number;
      txs: CoalTransaction[];
      periodSchedules: ArrivalSchedule[];
    }>();

    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();
    const { isoYear: currentIsoYear, weekNumber: currentWeek } = getISOWeekDetails(now);

    filteredTransactions.forEach((tx) => {
      const dateStr = tx.gateInTime || tx.suratJalanDate || tx.weighInTime || '';
      const info = getPeriodInfo(dateStr);

      if (!groupsMap.has(info.key)) {
        groupsMap.set(info.key, {
          periodKey: info.key,
          label: info.label,
          shortLabel: info.shortLabel,
          dateRange: info.dateRange,
          sortTimestamp: info.sortTimestamp,
          endTimestamp: info.endTimestamp,
          txs: [],
          periodSchedules: [],
        });
      }

      groupsMap.get(info.key)!.txs.push(tx);
    });

    // Attach active/completed schedules matching existing period buckets so vendors with PO schedules in that week/period also appear
    schedules.forEach((sch) => {
      if (sch.status === 'CANCELLED' || sch.status === 'REJECTED') return;
      const matchedMeta =
        (sch.poId ? poQuotaMeta.byId.get(sch.poId) : undefined) ||
        (sch.poNumber
          ? (poQuotaMeta.byNumber.get(sch.poNumber.trim().toUpperCase()) || [])[0]
          : undefined);
      const rawVendorName = sch.supplierName || matchedMeta?.po.supplierName || '';
      const normalizedVendor = normalizeSupplierName(rawVendorName);
      if (
        selectedSupplierFilter !== 'ALL' &&
        normalizedVendor !== selectedSupplierFilter
      ) {
        return;
      }
      if (!sch.etaDateTime) return;
      const info = getPeriodInfo(sch.etaDateTime);
      const targetGroup = groupsMap.get(info.key);
      if (targetGroup) {
        targetGroup.periodSchedules.push(sch);
      }
    });

    // Transform into computed HistoricalGroup array
    const groups: HistoricalGroup[] = Array.from(groupsMap.values()).map((g) => {
      const truckCount = g.txs.length;
      const completedTrucks = g.txs.filter((t) => t.status === 'COMPLETED').length;
      const inProgressTrucks = truckCount - completedTrucks;

      const nettoTons = Number(
        g.txs.reduce((acc, curr) => acc + getTransactionNettoTon(curr), 0).toFixed(2)
      );

      // Target kuota from associated POs (always stored in Kg -> convert to Tons)
      const poNumberById = new Map<string, string>();
      purchaseOrders.forEach((p) => {
        if (p.id && p.poNumber) poNumberById.set(p.id, p.poNumber);
      });
      const poNumbersInGroup = Array.from(
        new Set(
          g.txs
            .map((t) => (t.poNumber || (t.poId ? poNumberById.get(t.poId) : '') || '').trim())
            .filter(Boolean)
        )
      ).sort((a, b) => a.localeCompare(b, 'id-ID'));
      let targetTons = 0;

      poNumbersInGroup.forEach((poNo) => {
        const foundPo = purchaseOrders.find((p) => p.poNumber === poNo);
        if (foundPo && foundPo.targetTonnage) {
          targetTons += foundPo.targetTonnage / 1000;
        }
      });

      // If no PO target was configured, derive target from Surat Jalan or actual
      if (targetTons <= 0) {
        const sjTonSum = g.txs.reduce((acc, curr) => acc + (curr.suratJalanWeight ? curr.suratJalanWeight / 1000 : 0), 0);
        targetTons = Number((sjTonSum > 0 ? sjTonSum : nettoTons).toFixed(2));
      } else {
        targetTons = Number(targetTons.toFixed(2));
      }

      // Quality metrics averages from actual lab results
      const validCal = g.txs
        .filter((t) => t.labResults?.calorieGAR && t.labResults.calorieGAR > 0)
        .map((t) => t.labResults!.calorieGAR);
      const avgCalorieGAR = validCal.length > 0 ? Math.round(validCal.reduce((a, b) => a + b, 0) / validCal.length) : null;

      const validMoist = g.txs
        .filter((t) => t.labResults?.totalMoisture && t.labResults.totalMoisture > 0)
        .map((t) => t.labResults!.totalMoisture);
      const avgTotalMoisture = validMoist.length > 0 ? Number((validMoist.reduce((a, b) => a + b, 0) / validMoist.length).toFixed(1)) : null;

      const sumSjKg = g.txs.reduce((acc, curr) => acc + (curr.suratJalanWeight || 0), 0);
      const sumDiffKg = g.txs.reduce((acc, curr) => {
        const nettoKg = getTransactionNettoTon(curr) * 1000;
        const sjKg = curr.suratJalanWeight || 0;
        return acc + (sjKg > 0 && nettoKg > 0 ? nettoKg - sjKg : curr.weightDifference || 0);
      }, 0);
      const validShrink = g.txs
        .filter((t) => typeof t.shrinkagePercentage === 'number')
        .map((t) => t.shrinkagePercentage!);
      const avgShrinkagePct =
        sumSjKg > 0
          ? Number(((sumDiffKg / sumSjKg) * 100).toFixed(2))
          : validShrink.length > 0
            ? Number((validShrink.reduce((a, b) => a + b, 0) / validShrink.length).toFixed(2))
            : null;

      // Primary supplier & per-vendor breakdown (combining transactions + PO schedules in this period)
      const vendorStatsMap = new Map<
        string,
        {
          vendorName: string;
          truckCount: number;
          nettoTons: number;
          scheduledRits: number;
          poIds: Set<string>;
          poNumbers: Set<string>;
        }
      >();

      const getOrCreateVendorStat = (rawName: string) => {
        const name = normalizeSupplierName(rawName) || 'Tidak Disebutkan';
        const key = name.toUpperCase();
        if (!vendorStatsMap.has(key)) {
          vendorStatsMap.set(key, {
            vendorName: name,
            truckCount: 0,
            nettoTons: 0,
            scheduledRits: 0,
            poIds: new Set<string>(),
            poNumbers: new Set<string>(),
          });
        }
        return vendorStatsMap.get(key)!;
      };

      g.txs.forEach((t) => {
        const existing = getOrCreateVendorStat(t.supplierName);
        existing.truckCount += 1;
        existing.nettoTons = Number((existing.nettoTons + getTransactionNettoTon(t)).toFixed(2));
        if (t.poId) existing.poIds.add(t.poId);
        const poNo = (t.poNumber || (t.poId ? poNumberById.get(t.poId) : '') || '').trim();
        if (poNo) existing.poNumbers.add(poNo);
      });

      g.periodSchedules.forEach((sch) => {
        const matchedMeta =
          (sch.poId ? poQuotaMeta.byId.get(sch.poId) : undefined) ||
          (sch.poNumber
            ? (poQuotaMeta.byNumber.get(sch.poNumber.trim().toUpperCase()) || [])[0]
            : undefined);
        const existing = getOrCreateVendorStat(
          sch.supplierName || matchedMeta?.po.supplierName || ''
        );
        existing.scheduledRits += 1;
        if (sch.poId) existing.poIds.add(sch.poId);
        const poNo = (sch.poNumber || matchedMeta?.po.poNumber || '').trim();
        if (poNo) existing.poNumbers.add(poNo);
      });

      // Check if this group represents the current running period or a past period
      let isCurrent = false;
      if (periodType === 'MINGGUAN') {
        isCurrent = g.periodKey === `${currentIsoYear}-W${String(currentWeek).padStart(2, '0')}`;
      } else if (periodType === 'BULANAN') {
        isCurrent = g.periodKey === `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}`;
      } else {
        isCurrent = g.periodKey === `${currentYear}`;
      }
      const isPeriodPast = !isCurrent && now.getTime() > g.endTimestamp;

      const vendors = Array.from(vendorStatsMap.values())
        .map((v) => {
          const vendorKey = v.vendorName.toUpperCase();
          const matchedMetaMap = new Map<
            string,
            { po: PurchaseOrder; remainingKg: number; isQuotaClosed: boolean }
          >();

          v.poIds.forEach((pid) => {
            const meta = poQuotaMeta.byId.get(pid);
            if (meta) matchedMetaMap.set(meta.po.id, meta);
          });

          v.poNumbers.forEach((poNo) => {
            const candidates = poQuotaMeta.byNumber.get(poNo.toUpperCase()) || [];
            candidates.forEach((meta) => {
              const supUpper = normalizeSupplierName(meta.po.supplierName).toUpperCase();
              if (!supUpper || supUpper === vendorKey || candidates.length === 1) {
                matchedMetaMap.set(meta.po.id, meta);
              }
            });
          });

          if (matchedMetaMap.size === 0) {
            const supplierPos = poQuotaMeta.bySupplier.get(vendorKey) || [];
            supplierPos.forEach((meta) => matchedMetaMap.set(meta.po.id, meta));
          }

          const matchedMetas = Array.from(matchedMetaMap.values());
          let quotaStatus: 'CLOSE' | 'BERJALAN' | null = null;
          let remainingQuotaKg = 0;

          if (isPeriodPast) {
            // Periode week/bulan/tahun sudah lewat -> semua vendor di periode lalu berstatus CLOSE
            quotaStatus = 'CLOSE';
          } else if (matchedMetas.length > 0) {
            // Periode sedang berjalan: cek sisa kuota PO per vendor
            const hasAvailablePo = matchedMetas.some((m) => !m.isQuotaClosed);
            quotaStatus = hasAvailablePo ? 'BERJALAN' : 'CLOSE';
            remainingQuotaKg = matchedMetas.reduce(
              (sum, m) => sum + (!m.isQuotaClosed ? m.remainingKg : 0),
              0
            );
          } else if (isCurrent) {
            quotaStatus = 'BERJALAN';
          }

          return {
            vendorName: v.vendorName,
            truckCount: v.truckCount,
            nettoTons: v.nettoTons,
            scheduledRits: v.scheduledRits,
            poNumbers: Array.from(v.poNumbers).sort((a, b) => a.localeCompare(b, 'id-ID')),
            remainingQuotaKg,
            quotaStatus,
          };
        })
        .sort((a, b) => {
          const getStatusRank = (status: 'CLOSE' | 'BERJALAN' | null) =>
            status === 'BERJALAN' ? 0 : status === 'CLOSE' ? 1 : 2;
          const rankDiff = getStatusRank(a.quotaStatus) - getStatusRank(b.quotaStatus);
          if (rankDiff !== 0) return rankDiff;
          if (b.truckCount !== a.truckCount) return b.truckCount - a.truckCount;
          if (b.nettoTons !== a.nettoTons) return b.nettoTons - a.nettoTons;
          if (b.scheduledRits !== a.scheduledRits) return b.scheduledRits - a.scheduledRits;
          return a.vendorName.localeCompare(b.vendorName);
        });

      const primarySupplier = vendors.length > 0 ? vendors[0].vendorName : '-';

      return {
        id: g.periodKey,
        periodKey: g.periodKey,
        label: g.label,
        shortLabel: g.shortLabel,
        dateRange: g.dateRange,
        sortTimestamp: g.sortTimestamp,
        truckCount,
        completedTrucks,
        inProgressTrucks,
        nettoTons,
        targetTons,
        avgCalorieGAR,
        avgTotalMoisture,
        avgShrinkagePct,
        primarySupplier,
        poNumbers: poNumbersInGroup,
        vendors,
        isCurrent,
        isPeriodPast,
      };
    });

    // Sort chronologically (oldest to newest for natural left-to-right bar chart)
    return groups.sort((a, b) => a.sortTimestamp - b.sortTimestamp);
  }, [filteredTransactions, schedules, purchaseOrders, periodType, selectedSupplierFilter, poQuotaMeta]);

  // Overall totals across the aggregated real data
  const summary = useMemo(() => {
    if (historicalData.length === 0) {
      return {
        totalTons: 0,
        totalTarget: 0,
        totalTrucks: 0,
        completedTrucks: 0,
        inProgressTrucks: 0,
        avgTonsPerTruck: 0,
        achievementPct: 0,
        avgCalorie: null,
        avgMoisture: null,
        avgShrink: null,
      };
    }

    const totalTons = Number(historicalData.reduce((acc, curr) => acc + curr.nettoTons, 0).toFixed(2));
    // Deduplicate PO target quota across all periods so multi-week POs aren't summed multiple times
    const uniquePoNumbers = Array.from(new Set(filteredTransactions.map((t) => t.poNumber).filter(Boolean)));
    let uniquePoTargetTons = 0;
    uniquePoNumbers.forEach((poNo) => {
      const foundPo = purchaseOrders.find((p) => p.poNumber === poNo);
      if (foundPo && foundPo.targetTonnage) {
        uniquePoTargetTons += foundPo.targetTonnage / 1000;
      }
    });
    const fallbackSjTargetTons = filteredTransactions.reduce(
      (acc, curr) => acc + (curr.suratJalanWeight ? curr.suratJalanWeight / 1000 : 0),
      0
    );
    const totalTarget = Number(
      (uniquePoTargetTons > 0 ? uniquePoTargetTons : fallbackSjTargetTons > 0 ? fallbackSjTargetTons : totalTons).toFixed(2)
    );
    const totalTrucks = historicalData.reduce((acc, curr) => acc + curr.truckCount, 0);
    const completedTrucks = historicalData.reduce((acc, curr) => acc + curr.completedTrucks, 0);
    const inProgressTrucks = historicalData.reduce((acc, curr) => acc + curr.inProgressTrucks, 0);
    const avgTonsPerTruck = totalTrucks > 0 ? Number((totalTons / totalTrucks).toFixed(2)) : 0;
    const achievementPct = totalTarget > 0 ? Number(((totalTons / totalTarget) * 100).toFixed(1)) : 0;

    // Weighted calorie
    const itemsWithCal = historicalData.filter((d) => d.avgCalorieGAR !== null && d.nettoTons > 0);
    const sumCalWeighted = itemsWithCal.reduce((acc, curr) => acc + curr.avgCalorieGAR! * curr.nettoTons, 0);
    const sumCalTons = itemsWithCal.reduce((acc, curr) => acc + curr.nettoTons, 0);
    const avgCalorie = sumCalTons > 0 ? Math.round(sumCalWeighted / sumCalTons) : null;

    // Weighted moisture
    const itemsWithMoist = historicalData.filter((d) => d.avgTotalMoisture !== null && d.nettoTons > 0);
    const sumMoistWeighted = itemsWithMoist.reduce((acc, curr) => acc + curr.avgTotalMoisture! * curr.nettoTons, 0);
    const sumMoistTons = itemsWithMoist.reduce((acc, curr) => acc + curr.nettoTons, 0);
    const avgMoisture = sumMoistTons > 0 ? Number((sumMoistWeighted / sumMoistTons).toFixed(1)) : null;

    // Weighted shrinkage
    const itemsWithShrink = historicalData.filter((d) => d.avgShrinkagePct !== null && d.nettoTons > 0);
    const sumShrinkWeighted = itemsWithShrink.reduce((acc, curr) => acc + curr.avgShrinkagePct! * curr.nettoTons, 0);
    const sumShrinkTons = itemsWithShrink.reduce((acc, curr) => acc + curr.nettoTons, 0);
    const avgShrink = sumShrinkTons > 0 ? Number((sumShrinkWeighted / sumShrinkTons).toFixed(2)) : null;

    return {
      totalTons,
      totalTarget,
      totalTrucks,
      completedTrucks,
      inProgressTrucks,
      avgTonsPerTruck,
      achievementPct,
      avgCalorie,
      avgMoisture,
      avgShrink,
    };
  }, [historicalData, filteredTransactions, purchaseOrders]);

  // Breakdown ritase & pengiriman on-progress per vendor untuk pop-up hover kartu Total Ritase Armada
  const vendorRitaseBreakdown: VendorRitaseBreakdown[] = useMemo(() => {
    const poById = new Map<string, PurchaseOrder>();
    const poByNumber = new Map<string, PurchaseOrder>();
    purchaseOrders.forEach((po) => {
      poById.set(po.id, po);
      if (po.poNumber) {
        poByNumber.set(po.poNumber.trim().toUpperCase(), po);
      }
    });

    const vendorMap = new Map<
      string,
      {
        vendorName: string;
        txs: CoalTransaction[];
        activeSchedules: ArrivalSchedule[];
        poNumbers: Set<string>;
      }
    >();

    const getOrCreate = (rawName: string) => {
      const normalized = normalizeSupplierName(rawName) || 'Tidak Disebutkan';
      const key = normalized.toUpperCase();
      if (!vendorMap.has(key)) {
        vendorMap.set(key, {
          vendorName: normalized,
          txs: [],
          activeSchedules: [],
          poNumbers: new Set<string>(),
        });
      }
      return vendorMap.get(key)!;
    };

    filteredTransactions.forEach((tx) => {
      const entry = getOrCreate(tx.supplierName);
      entry.txs.push(tx);
      if (tx.poNumber && tx.poNumber.trim()) {
        entry.poNumbers.add(tx.poNumber.trim());
      }
    });

    schedules.forEach((sch) => {
      if (sch.status === 'CANCELLED') return;
      const normalizedVendor = normalizeSupplierName(sch.supplierName);
      if (
        selectedSupplierFilter !== 'ALL' &&
        normalizedVendor !== selectedSupplierFilter
      ) {
        return;
      }

      const matchedPo =
        (sch.poId ? poById.get(sch.poId) : undefined) ||
        (sch.poNumber ? poByNumber.get(sch.poNumber.trim().toUpperCase()) : undefined);

      // Abaikan jadwal sisa dari PO yang sudah ditutup (CLOSED)
      if (matchedPo?.status === 'CLOSED' && sch.status !== 'COMPLETED') {
        return;
      }

      const entry = getOrCreate(normalizedVendor || matchedPo?.supplierName || '');
      entry.activeSchedules.push(sch);
      if (sch.poNumber && sch.poNumber.trim()) {
        entry.poNumbers.add(sch.poNumber.trim());
      }
    });

    const list: VendorRitaseBreakdown[] = Array.from(vendorMap.values()).map((entry) => {
      const totalReceivedRits = entry.txs.length;
      const completedRits = entry.txs.filter((t) => t.status === 'COMPLETED').length;
      const inProcessRits = entry.txs.filter(
        (t) => t.status !== 'COMPLETED' && t.status !== 'REJECTED'
      ).length;

      const totalScheduledRits = entry.activeSchedules.length;
      const completedScheduleIds = new Set<string>();
      entry.activeSchedules.forEach((s) => {
        if (s.status === 'COMPLETED') completedScheduleIds.add(s.id);
      });
      entry.txs.forEach((t) => {
        if (t.status === 'COMPLETED' && t.scheduleId) {
          completedScheduleIds.add(t.scheduleId);
        }
      });

      const effectiveCompletedForSchedule = Math.max(completedRits, completedScheduleIds.size);
      const remainingFromSchedule =
        totalScheduledRits > 0
          ? Math.max(0, totalScheduledRits - effectiveCompletedForSchedule)
          : 0;
      const awaitingArrivalRits = Math.max(0, remainingFromSchedule - inProcessRits);
      const onProgressTotalRits = inProcessRits + awaitingArrivalRits;

      const nettoTons = Number(
        entry.txs.reduce((acc, curr) => acc + getTransactionNettoTon(curr), 0).toFixed(2)
      );
      const avgTonsPerRit =
        totalReceivedRits > 0 ? Number((nettoTons / totalReceivedRits).toFixed(2)) : 0;

      return {
        vendorName: entry.vendorName,
        totalReceivedRits,
        completedRits,
        inProcessRits,
        totalScheduledRits,
        awaitingArrivalRits,
        onProgressTotalRits,
        nettoTons,
        avgTonsPerRit,
        poNumbers: Array.from(entry.poNumbers),
      };
    });

    return list.sort((a, b) => {
      if (b.onProgressTotalRits !== a.onProgressTotalRits) {
        return b.onProgressTotalRits - a.onProgressTotalRits;
      }
      if (b.totalReceivedRits !== a.totalReceivedRits) {
        return b.totalReceivedRits - a.totalReceivedRits;
      }
      return a.vendorName.localeCompare(b.vendorName);
    });
  }, [filteredTransactions, schedules, purchaseOrders, selectedSupplierFilter]);

  const totalVendorOnProgressRits = useMemo(
    () => vendorRitaseBreakdown.reduce((acc, v) => acc + v.onProgressTotalRits, 0),
    [vendorRitaseBreakdown]
  );

  // Max ton for scaling chart bars
  const maxTon = useMemo(() => {
    if (historicalData.length === 0) return 1;
    const max = Math.max(...historicalData.map((d) => Math.max(d.nettoTons, d.targetTons)));
    return max > 0 ? max : 1;
  }, [historicalData]);

  // Tabel Rincian: urutan periode/week terbaru di atas + pagination maks. 4 baris per halaman
  const TABLE_PAGE_SIZE = 4;
  const [tablePage, setTablePage] = useState<number>(1);

  useEffect(() => {
    setTablePage(1);
  }, [periodType, selectedSupplierFilter]);

  const tableHistoricalData = useMemo(
    () => [...historicalData].sort((a, b) => b.sortTimestamp - a.sortTimestamp),
    [historicalData]
  );

  const totalTablePages = Math.max(1, Math.ceil(tableHistoricalData.length / TABLE_PAGE_SIZE));
  const safeTablePage = Math.min(tablePage, totalTablePages);
  const tableStartIdx = (safeTablePage - 1) * TABLE_PAGE_SIZE;
  const tableEndIdx = Math.min(tableStartIdx + TABLE_PAGE_SIZE, tableHistoricalData.length);
  const paginatedTableData = tableHistoricalData.slice(tableStartIdx, tableEndIdx);

  const tablePageNumbers: (number | 'ellipsis')[] = (() => {
    const pages: (number | 'ellipsis')[] = [];
    if (totalTablePages <= 7) {
      for (let i = 1; i <= totalTablePages; i++) pages.push(i);
      return pages;
    }
    pages.push(1);
    if (safeTablePage > 3) pages.push('ellipsis');
    const start = Math.max(2, safeTablePage - 1);
    const end = Math.min(totalTablePages - 1, safeTablePage + 1);
    for (let i = start; i <= end; i++) pages.push(i);
    if (safeTablePage < totalTablePages - 2) pages.push('ellipsis');
    pages.push(totalTablePages);
    return pages;
  })();

  // Export real historical data to CSV
  const handleExportCSV = () => {
    if (historicalData.length === 0) return;

    const headers = [
      'Periode',
      'Rentang Tanggal',
      'No. PO',
      'Total Ritase Truk',
      'Ritase Selesai',
      'Ritase Dalam Proses',
      'Tonase Netto (Ton)',
      'Target Kuota (Ton)',
      'Ketercapaian (%)',
      'Rerata Kalori GAR (kcal/kg)',
      'Rerata Moisture TM (%)',
      'Rerata Susut SJ (%)',
      'Supplier Terbanyak',
    ];

    const rows = historicalData.map((item) => {
      const pct = item.targetTons > 0 ? ((item.nettoTons / item.targetTons) * 100).toFixed(1) : '0';
      const supplierStatusText =
        item.vendors.length > 0
          ? item.vendors
              .map((v) => (v.quotaStatus ? `${v.vendorName} (${v.quotaStatus})` : v.vendorName))
              .join('; ')
          : item.primarySupplier;
      return [
        item.label,
        item.dateRange,
        item.poNumbers.length > 0 ? item.poNumbers.join(', ') : '-',
        item.truckCount,
        item.completedTrucks,
        item.inProgressTrucks,
        item.nettoTons.toFixed(2),
        item.targetTons.toFixed(2),
        `${pct}%`,
        item.avgCalorieGAR !== null ? item.avgCalorieGAR : '-',
        item.avgTotalMoisture !== null ? item.avgTotalMoisture : '-',
        item.avgShrinkagePct !== null ? `${item.avgShrinkagePct}%` : '-',
        supplierStatusText,
      ];
    });

    downloadCsvFile(
      `historical_real_penerimaan_batubara_${periodType.toLowerCase()}_${new Date().toISOString().slice(0, 10)}.csv`,
      headers,
      rows
    );
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-sm space-y-5">
      {/* Header with Title and Dropdown List Selector */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-800">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
              <BarChart3 className="w-4 h-4 text-amber-500" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-black text-slate-900 tracking-wide">
                Riwayat Penerimaan
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Kalkulasi otomatis dari data transaksi riil yang telah di-input di Pos Security, Timbangan, QC, dan Bongkar
              </p>
            </div>
          </div>
        </div>

        {/* Controls: Dropdown List Periode, Filter Supplier & Export CSV */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Main Dropdown List for Periode as requested */}
          <div className="flex items-center gap-2 bg-white p-1 rounded-xl border border-slate-300 shadow-xs">
            <span className="text-xs font-bold text-slate-700 pl-2 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-amber-600" />
              <span>Periode:</span>
            </span>

            <div className="relative">
              <select
                value={periodType}
                onChange={(e) => setPeriodType(e.target.value as HistoricalPeriodType)}
                aria-label="Pilih Periode Riwayat Transaksi"
                className="appearance-none bg-white text-slate-900 font-bold text-xs py-1.5 pl-3 pr-8 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-amber-500 cursor-pointer shadow-xs"
              >
                <option value="MINGGUAN">📅 Mingguan (Rekap Tiap Minggu)</option>
                <option value="BULANAN">📆 Bulanan (Rekap Tiap Bulan)</option>
                <option value="TAHUNAN">📊 Tahunan (Rekap Tiap Tahun)</option>
              </select>
              <ChevronDown className="w-4 h-4 text-slate-600 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          </div>

          {/* Supplier Quick Filter (if multiple suppliers exist) */}
          {availableSuppliers.length > 1 && (
            <div className="flex items-center gap-1.5 bg-white p-1 rounded-xl border border-slate-300 shadow-xs">
              <Filter className="w-3.5 h-3.5 text-slate-500 ml-1.5" />
              <select
                value={selectedSupplierFilter}
                onChange={(e) => setSelectedSupplierFilter(e.target.value)}
                aria-label="Filter Supplier"
                className="appearance-none bg-white text-slate-900 font-semibold text-xs py-1.5 pl-2 pr-7 rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-500 cursor-pointer"
              >
                <option value="ALL">Semua Supplier ({availableSuppliers.length})</option>
                {availableSuppliers.map((sup) => (
                  <option key={sup} value={sup}>{sup}</option>
                ))}
              </select>
            </div>
          )}

          {/* Export CSV Button */}
          {historicalData.length > 0 && (
            <button
              type="button"
              onClick={handleExportCSV}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-800 text-xs font-bold rounded-lg border border-slate-300 transition-colors shadow-xs cursor-pointer"
              title="Download Rekap Historical CSV"
            >
              <Download className="w-3.5 h-3.5 text-amber-600" />
              <span className="hidden sm:inline">Ekspor CSV</span>
            </button>
          )}
        </div>
      </div>

      {/* When NO transactions have been created yet */}
      {historicalData.length === 0 ? (
        <div className="text-center py-12 px-4 bg-slate-50 border border-dashed border-slate-300 rounded-xl">
          <div className="w-12 h-12 rounded-xl bg-amber-100 border border-amber-300 flex items-center justify-center mx-auto mb-3 shadow-xs">
            <BarChart3 className="w-6 h-6 text-amber-700" />
          </div>
          <h4 className="text-sm font-bold text-slate-900">
            Belum Ada Transaksi Penerimaan yang Tercatat
          </h4>
          <p className="text-xs text-slate-600 max-w-lg mx-auto mt-1 leading-relaxed">
            Semua data dummy telah dihapus. Rekapitulasi historis penerimaan batubara periode <strong className="text-slate-900 font-semibold">{periodType.toLowerCase()}</strong> akan otomatis terhitung dan tersaji secara akurat dari setiap armada yang dibuat melalui alur operasional terminal.
          </p>

          {onNavigate && (
            <div className="mt-5 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('security')}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs rounded-lg transition-colors shadow-xs cursor-pointer"
              >
                <PlusCircle className="w-4 h-4" />
                <span>Input Armada di Pos Security</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('po')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-100 text-slate-800 font-bold text-xs rounded-lg border border-slate-300 transition-colors shadow-xs cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                <span>Lihat Purchase Order (PO)</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Summary KPI Cards: Tonase Netto and Ritase Armada */}
          <div className="relative z-20 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* KPI 1: Total Tonase */}
            <div className="bg-gradient-to-b from-white via-white to-slate-50/90 border border-slate-300/90 border-b-[4px] border-b-slate-300 rounded-xl p-4 shadow-[0_10px_22px_-6px_rgba(15,23,42,0.16),0_4px_8px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.95)] hover:-translate-y-0.5 hover:shadow-[0_14px_26px_-6px_rgba(15,23,42,0.2),0_6px_10px_-3px_rgba(15,23,42,0.1),inset_0_1px_0_rgba(255,255,255,1)] transition-all duration-200">
              <div className="flex items-center justify-between text-slate-600 text-xs mb-1 font-medium">
                <span>Total Tonase Netto Riil</span>
                <Scale className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-black text-slate-950 font-mono-num">
                  {summary.totalTons.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
                <span className="text-xs font-bold text-slate-600">Ton</span>
              </div>
              <div className="mt-2 text-[11px] text-slate-600 flex items-center justify-between border-t border-slate-100 pt-1.5">
                <span>Target: <strong className="text-slate-900 font-mono-num font-bold">{summary.totalTarget.toLocaleString('id-ID')} Ton</strong></span>
                <span className={`font-mono-num font-bold ${summary.achievementPct >= 95 ? 'text-emerald-700' : 'text-amber-800'}`}>
                  {summary.achievementPct.toFixed(1)}% Capaian
                </span>
              </div>
            </div>

            {/* KPI 2: Total Ritase & Rata-rata Muatan (with Vendor On-Progress Hover Pop-up) */}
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
              <div className="flex items-center justify-between text-slate-600 text-xs mb-1 font-medium">
                <span>Total Ritase Armada Diterima</span>
                <Truck className="w-4 h-4 text-sky-600" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-black text-slate-950 font-mono-num">
                  {summary.totalTrucks.toLocaleString('id-ID')}
                </span>
                <span className="text-xs font-bold text-slate-600">Ritase</span>
              </div>
              <div className="mt-2 text-[11px] text-slate-600 flex items-center justify-between border-t border-slate-100 pt-1.5">
                <span>{summary.completedTrucks} Selesai · {summary.inProgressTrucks} Proses</span>
                <span className="font-mono-num font-bold text-sky-800">
                  {summary.avgTonsPerTruck.toFixed(2)} T/Rit
                </span>
              </div>

              {/* Hover Pop-up Notification: Breakdown Ritase & On Progress per Vendor */}
              {isRitasePopupOpen && (
                <div
                  className="absolute top-full right-0 pt-2 w-full sm:w-[440px] z-50"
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
                        <strong className="text-slate-900">{summary.totalTrucks} Rit</strong>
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
          </div>

          {/* Visual Histogram Chart (Bar Chart of Volume vs Target) */}
          <div className="relative z-0 bg-white border border-slate-300 rounded-xl p-5 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-amber-600" />
                <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                  Grafik Realisasi Tonase Netto Penerimaan ({periodType === 'MINGGUAN' ? 'Per Minggu' : periodType === 'BULANAN' ? 'Per Bulan' : 'Per Tahun'})
                </h4>
              </div>
              <div className="flex items-center gap-4 text-xs font-medium">
                <div className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-xs bg-amber-500 inline-block shadow-xs" />
                  <span className="text-slate-700">Realisasi Tonase Netto</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-xs bg-slate-200 border border-slate-400 inline-block" />
                  <span className="text-slate-700">Target Kuota PO</span>
                </div>
              </div>
            </div>

            {/* Dynamic Bar Chart Visualization */}
            <div className="pt-4 pb-2 overflow-x-auto">
              <div className="min-w-[420px] flex items-end gap-3 sm:gap-4 h-44 px-4 border-b border-slate-300">
                {historicalData.map((item, idx) => {
                  const actualHeightPct = Math.round((item.nettoTons / maxTon) * 100);
                  const targetHeightPct = Math.round((item.targetTons / maxTon) * 100);
                  const isAchieved = item.targetTons > 0 ? item.nettoTons >= item.targetTons * 0.95 : true;
                  const tooltipHorizontalAlign =
                    historicalData.length > 1 && idx === 0
                      ? 'left-0'
                      : historicalData.length > 1 && idx === historicalData.length - 1
                        ? 'right-0'
                        : 'left-1/2 -translate-x-1/2';

                  return (
                    <div key={item.id} className="flex-1 flex flex-col items-center justify-end h-full group relative">
                      {/* Tooltip on hover */}
                      <div
                        className={`absolute top-1 ${tooltipHorizontalAlign} z-30 hidden group-hover:flex flex-col items-start pointer-events-none whitespace-nowrap bg-white border border-slate-300 text-slate-900 text-[11px] px-3 py-2 rounded-lg shadow-lg ring-1 ring-slate-900/5 space-y-1`}
                      >
                        <span className="font-bold text-amber-800 leading-tight">{item.label}</span>
                        <span className="font-mono-num font-bold text-slate-900 leading-tight">
                          {item.nettoTons.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Ton ({item.truckCount} rit)
                        </span>
                        <span className="text-[10px] font-medium text-slate-600 leading-tight">
                          Target: {item.targetTons.toLocaleString('id-ID')} Ton
                        </span>
                        {item.vendors.length > 0 && (
                          <div className="w-full pt-1 mt-0.5 border-t border-slate-200 space-y-0.5">
                            <span className="text-[9px] font-bold uppercase tracking-wider text-slate-500 block">
                              Vendor ({item.vendors.length}):
                            </span>
                            {item.vendors.slice(0, 4).map((v) => (
                              <div
                                key={v.vendorName}
                                className="flex items-center justify-between gap-3 text-[10px] leading-tight"
                              >
                                <span className="font-semibold text-slate-800">
                                  {v.vendorName}
                                  {v.quotaStatus && (
                                    <span
                                      className={`ml-1 font-bold ${
                                        v.quotaStatus === 'CLOSE' ? 'text-rose-700' : 'text-emerald-700'
                                      }`}
                                    >
                                      ({v.quotaStatus})
                                    </span>
                                  )}
                                </span>
                                <span className="font-mono-num font-bold text-amber-800">
                                  {v.truckCount > 0
                                    ? `${v.nettoTons.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} T (${v.truckCount} rit)`
                                    : `Jadwal ${v.scheduledRits} rit`}
                                </span>
                              </div>
                            ))}
                            {item.vendors.length > 4 && (
                              <span className="text-[9px] text-slate-500 italic block">
                                +{item.vendors.length - 4} vendor lainnya
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Dual Bar Container: Target Behind, Actual in Front */}
                      <div className="w-full max-w-[54px] flex items-end justify-center relative h-full">
                        {/* Target Bar Background Guide */}
                        <div 
                          className="absolute w-full rounded-t bg-slate-100 border-t-2 border-slate-300 transition-all duration-300"
                          style={{ height: `${Math.min(100, Math.max(10, targetHeightPct))}%` }}
                          title={`Target: ${item.targetTons.toLocaleString('id-ID')} Ton`}
                        />

                        {/* Actual Netto Bar */}
                        <div 
                          className={`relative z-10 w-4/5 rounded-t transition-all duration-500 group-hover:brightness-105 shadow-xs ${
                            item.isCurrent
                              ? 'bg-gradient-to-t from-amber-600 to-amber-500 border-t-2 border-amber-300'
                              : isAchieved
                              ? 'bg-gradient-to-t from-amber-600 to-amber-500'
                              : 'bg-gradient-to-t from-amber-700 to-amber-600'
                          }`}
                          style={{ height: `${Math.min(100, Math.max(10, actualHeightPct))}%` }}
                        >
                          {/* Live pulsing dot for current period */}
                          {item.isCurrent && (
                            <span className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-emerald-300 animate-ping" />
                          )}
                        </div>
                      </div>

                      {/* Value Above Bar */}
                      <div className="mt-1 text-[10px] font-mono-num font-bold text-slate-800 group-hover:text-amber-800 transition-colors">
                        {item.nettoTons >= 1000 ? `${(item.nettoTons / 1000).toFixed(1)}k T` : `${item.nettoTons.toFixed(1)} T`}
                      </div>

                      {/* Period Label Below Axis */}
                      <div className="mt-1 text-[11px] font-bold text-slate-700 group-hover:text-slate-950 transition-colors truncate max-w-[110px] text-center">
                        {item.shortLabel}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="text-[11px] text-slate-600 flex flex-wrap items-center justify-between pt-1">
              <span>* Data dihitung 100% dari transaksi riil yang tercatat di database sistem tanpa data dummy.</span>
              <span className="text-emerald-700 font-bold flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Sinkron Real-time
              </span>
            </div>
          </div>

          {/* Detailed Historical Data Table */}
          <div className="coal-receiving-blue-card rounded-xl overflow-hidden">
            <div className="coal-receiving-blue-header px-4 py-3.5 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-1.5 rounded-lg bg-white/15 border border-white/25 shadow-2xs shrink-0">
                  <Layers className="w-4 h-4 text-sky-100" />
                </div>
                <h4 className="text-xs font-extrabold uppercase tracking-wider coal-blue-header-text">
                  Tabel Rincian Penerimaan Batubara ({periodType === 'MINGGUAN' ? 'Mingguan' : periodType === 'BULANAN' ? 'Bulanan' : 'Tahunan'})
                </h4>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <div className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-white/15 border border-white/30 coal-blue-header-text">
                  Total Record: <strong className="font-mono-num font-extrabold">{historicalData.length}</strong> Periode Riil
                </div>
                <button
                  type="button"
                  onClick={() => setIsReceivingTableOpen((prev) => !prev)}
                  className="coal-blue-toggle-btn inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-b-2 border-slate-200 border-b-slate-300 bg-white hover:bg-sky-50 text-[11px] font-bold text-black transition-colors cursor-pointer shadow-2xs shrink-0"
                  aria-expanded={isReceivingTableOpen}
                >
                  <span className="text-black">{isReceivingTableOpen ? 'Sembunyikan Tabel' : 'Tampilkan Tabel'}</span>
                  {isReceivingTableOpen ? (
                    <ChevronUp className="w-3.5 h-3.5 text-blue-700" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-blue-700" />
                  )}
                </button>
              </div>
            </div>

            {isReceivingTableOpen && (
            <>
            <div className="overflow-x-auto">
              <table className="coal-receiving-blue-table w-full text-left text-xs text-slate-900">
                <thead className="font-bold text-[11px] uppercase tracking-wider">
                  <tr>
                    <th className="py-3 px-3.5">Periode / Rentang Tanggal</th>
                    <th className="py-3 px-3">No. PO</th>
                    <th className="py-3 px-3 text-right">Ritase Truk</th>
                    <th className="py-3 px-3 text-right">Tonase Netto (Ton)</th>
                    <th className="py-3 px-3 text-right">Target Kuota (Ton)</th>
                    <th className="py-3 px-3 text-center">% Capaian</th>
                    <th className="py-3 px-3 text-right">Kalori GAR</th>
                    <th className="py-3 px-3 text-right">Moisture (TM)</th>
                    <th className="py-3 px-3 text-right">Susut SJ</th>
                    <th className="py-3 px-3.5 min-w-[210px]">Supplier Utama</th>
                    <th className="py-3 px-3 text-center w-[116px]">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-blue-200/80">
                  {paginatedTableData.map((row) => {
                    const achievement = row.targetTons > 0 ? (row.nettoTons / row.targetTons) * 100 : 0;
                    const isTargetAchieved = achievement >= 95;

                    return (
                      <tr 
                        key={row.id} 
                        className={`transition-colors ${
                          row.isCurrent ? 'row-current-period font-medium' : ''
                        }`}
                      >
                        {/* Period Label */}
                        <td className="py-3 px-3.5 whitespace-nowrap">
                          <div className="font-bold text-slate-900 flex items-center gap-1.5">
                            <span>{row.label}</span>
                            {row.isCurrent && (
                              <span className="badge-blue-vivid px-2 py-0.5 rounded text-[10px] font-bold border">
                                Berjalan
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-blue-900/75 font-mono-num font-medium">{row.dateRange}</div>
                        </td>

                        {/* No. PO */}
                        <td className="py-3 px-3">
                          {row.poNumbers.length > 0 ? (
                            <div className="flex flex-wrap items-center gap-1 max-w-[190px]">
                              {row.poNumbers.map((poNo) => (
                                <span
                                  key={poNo}
                                  className="inline-flex items-center px-2 py-0.5 rounded bg-blue-50 text-blue-900 border border-blue-200/90 font-mono-num font-bold text-[11px] whitespace-nowrap"
                                >
                                  {poNo}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-slate-400 font-normal">-</span>
                          )}
                        </td>

                        {/* Truck Count */}
                        <td className="py-3 px-3 text-right font-mono-num font-bold text-slate-900">
                          {row.truckCount.toLocaleString('id-ID')}
                          <span className="text-[10px] text-blue-900/70 ml-1 font-sans font-normal">rit</span>
                        </td>

                        {/* Netto Tons */}
                        <td className="py-3 px-3 text-right font-mono-num font-black netto-blue-accent">
                          {row.nettoTons.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>

                        {/* Target Tons */}
                        <td className="py-3 px-3 text-right font-mono-num font-semibold text-slate-700">
                          {row.targetTons.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>

                        {/* Achievement % */}
                        <td className="py-3 px-3 text-center">
                          <div className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono-num font-bold border shadow-xs ${
                            isTargetAchieved 
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                              : 'bg-amber-50 text-amber-800 border-amber-300'
                          }`}>
                            {achievement.toFixed(1)}%
                          </div>
                        </td>

                        {/* Calorie */}
                        <td className="py-3 px-3 text-right font-mono-num font-bold text-amber-800">
                          {row.avgCalorieGAR !== null ? (
                            <>
                              {row.avgCalorieGAR.toLocaleString('id-ID')}
                              <span className="text-[10px] text-slate-500 ml-1 font-sans font-normal">kcal</span>
                            </>
                          ) : (
                            <span className="text-slate-400 font-normal">-</span>
                          )}
                        </td>

                        {/* Moisture */}
                        <td className="py-3 px-3 text-right font-mono-num font-semibold text-slate-700">
                          {row.avgTotalMoisture !== null ? `${row.avgTotalMoisture.toFixed(1)}%` : '-'}
                        </td>

                        {/* Shrinkage */}
                        <td className="py-3 px-3 text-right font-mono-num font-bold">
                          {row.avgShrinkagePct !== null ? (
                            <span
                              className={
                                row.avgShrinkagePct <
                                -(
                                  purchaseOrders.find((po) => po.status === 'ACTIVE')?.tolerancePercentage ??
                                  purchaseOrders[0]?.tolerancePercentage ??
                                  5
                                )
                                  ? 'text-rose-700'
                                  : 'text-slate-700'
                              }
                            >
                              {row.avgShrinkagePct > 0 ? '+' : ''}{row.avgShrinkagePct.toFixed(2)}%
                            </span>
                          ) : (
                            <span className="text-slate-400 font-normal">-</span>
                          )}
                        </td>

                        {/* Supplier Utama & Status Kuota PO per Vendor (sejajar per nama vendor) */}
                        <td colSpan={2} className="p-0 align-top min-w-[326px]">
                          {row.vendors.length > 0 ? (
                            <div className="divide-y divide-blue-200/60">
                              {row.vendors.map((vendor) => {
                                const poInfoText =
                                  vendor.poNumbers.length > 0
                                    ? `PO: ${vendor.poNumbers.join(', ')}`
                                    : '';
                                const quotaTooltip = row.isPeriodPast
                                  ? `${vendor.vendorName} — Periode ${row.label} sudah lewat (CLOSE)${poInfoText ? ` · ${poInfoText}` : ''}`
                                  : vendor.quotaStatus === 'CLOSE'
                                    ? `${vendor.vendorName} — Kuota PO sudah habis / Close (< 33.000 Kg)${poInfoText ? ` · ${poInfoText}` : ''}`
                                    : vendor.quotaStatus === 'BERJALAN'
                                      ? `${vendor.vendorName} — Periode berjalan · Kuota PO tersedia: ${vendor.remainingQuotaKg.toLocaleString('id-ID')} Kg${poInfoText ? ` · ${poInfoText}` : ''}`
                                      : vendor.vendorName;
                                return (
                                  <div
                                    key={vendor.vendorName}
                                    title={quotaTooltip}
                                    className="grid grid-cols-[minmax(200px,1fr)_116px] items-center"
                                  >
                                    {/* Kolom Nama Supplier Utama */}
                                    <div className="py-2.5 px-3.5 min-w-0">
                                      <div className="font-semibold text-slate-900 leading-snug">
                                        {vendor.vendorName}
                                      </div>
                                      {(row.vendors.length > 1 || vendor.truckCount === 0) && (
                                        <div className="text-[10px] font-mono-num text-slate-600 flex flex-wrap items-center gap-x-2 mt-0.5">
                                          <span>
                                            {vendor.truckCount > 0
                                              ? `${vendor.truckCount} rit · ${vendor.nettoTons.toLocaleString('id-ID', {
                                                  minimumFractionDigits: 2,
                                                  maximumFractionDigits: 2,
                                                })} T`
                                              : `Jadwal PO: ${vendor.scheduledRits} rit`}
                                          </span>
                                          {vendor.poNumbers.length > 0 && vendor.truckCount === 0 && (
                                            <span className="text-blue-800 font-semibold">
                                              · {vendor.poNumbers.join(', ')}
                                            </span>
                                          )}
                                        </div>
                                      )}
                                    </div>

                                    {/* Kolom Status per Vendor (CLOSE / BERJALAN) */}
                                    <div className="py-2.5 px-3 flex items-center justify-center">
                                      {vendor.quotaStatus ? (
                                        <span
                                          className={`inline-flex items-center justify-center px-2.5 py-0.5 rounded text-[10px] font-bold tracking-wide border shadow-xs whitespace-nowrap ${
                                            vendor.quotaStatus === 'CLOSE'
                                              ? 'bg-rose-50 text-rose-800 border-rose-300'
                                              : 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                          }`}
                                        >
                                          {vendor.quotaStatus === 'CLOSE' ? 'CLOSE' : 'BERJALAN'}
                                        </span>
                                      ) : (
                                        <span
                                          className={`inline-flex items-center justify-center px-2.5 py-0.5 rounded text-[10px] font-bold tracking-wide border shadow-xs whitespace-nowrap ${
                                            isTargetAchieved
                                              ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                              : row.isCurrent
                                                ? 'badge-blue-vivid'
                                                : 'bg-amber-50 text-amber-800 border-amber-300'
                                          }`}
                                        >
                                          {isTargetAchieved ? 'TERCAPAI' : row.isCurrent ? 'BERJALAN' : 'EVALUASI'}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <div className="grid grid-cols-[minmax(200px,1fr)_116px] items-center">
                              <div className="py-3 px-3.5 text-slate-400 font-normal">-</div>
                              <div className="py-3 px-3 flex items-center justify-center">
                                <span
                                  className={`px-2.5 py-0.5 rounded text-[10px] font-bold tracking-wide border shadow-xs ${
                                    isTargetAchieved
                                      ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                      : row.isCurrent
                                        ? 'badge-blue-vivid'
                                        : 'bg-amber-50 text-amber-800 border-amber-300'
                                  }`}
                                >
                                  {isTargetAchieved ? 'TERCAPAI' : row.isCurrent ? 'BERJALAN' : 'EVALUASI'}
                                </span>
                              </div>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>

                {/* Total Summary Footer Row */}
                <tfoot className="font-bold text-[11px]">
                  <tr>
                    <td className="py-3.5 px-3.5 uppercase tracking-wider">
                      TOTAL & RATA-RATA ({periodType})
                    </td>
                    <td className="py-3.5 px-3 font-mono-num font-bold whitespace-nowrap">
                      {new Set(historicalData.flatMap((r) => r.poNumbers)).size}{' '}
                      <span className="tfoot-muted-blue text-[10px] font-sans font-normal">PO</span>
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono-num font-bold">
                      {summary.totalTrucks.toLocaleString('id-ID')} <span className="tfoot-muted-blue text-[10px] font-sans font-normal">rit</span>
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono-num font-black">
                      {summary.totalTons.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Ton
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono-num font-semibold">
                      {summary.totalTarget.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Ton
                    </td>
                    <td className="py-3.5 px-3 text-center font-mono-num font-extrabold">
                      {summary.achievementPct.toFixed(1)}%
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono-num font-bold">
                      {summary.avgCalorie !== null ? `${summary.avgCalorie.toLocaleString('id-ID')} kcal` : '-'}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono-num font-semibold">
                      {summary.avgMoisture !== null ? `${summary.avgMoisture.toFixed(1)}%` : '-'}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono-num font-bold">
                      {summary.avgShrink !== null ? `${summary.avgShrink > 0 ? '+' : ''}${summary.avgShrink.toFixed(2)}%` : '-'}
                    </td>
                    <td colSpan={2} className="py-3.5 px-3 text-center font-medium">
                      <span className="tfoot-muted-blue">Rerata muatan:</span>{' '}
                      <strong className="font-mono-num font-extrabold">{summary.avgTonsPerTruck.toFixed(2)} Ton/rit</strong>
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Pagination Bar (Maksimal 4 periode per halaman, terbaru di atas) */}
            {tableHistoricalData.length > 0 && (
              <div className="px-4 py-3 bg-white border-t border-blue-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                <div className="text-slate-600 font-mono-num">
                  Menampilkan{' '}
                  <strong className="text-slate-900 font-bold">
                    {tableStartIdx + 1}–{tableEndIdx}
                  </strong>{' '}
                  dari{' '}
                  <strong className="text-slate-900 font-bold">{tableHistoricalData.length}</strong>{' '}
                  Periode <span className="text-slate-400 mx-1">·</span>
                  <span>
                    Halaman <strong className="text-slate-900 font-bold">{safeTablePage}</strong> /{' '}
                    {totalTablePages}
                  </span>
                </div>

                {totalTablePages > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={safeTablePage <= 1}
                      onClick={() => setTablePage((p) => Math.max(1, p - 1))}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-semibold transition-colors ${
                        safeTablePage <= 1
                          ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                          : 'bg-white hover:bg-blue-50 border-blue-300 text-blue-900 cursor-pointer'
                      }`}
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span>Sebelumnya</span>
                    </button>

                    {tablePageNumbers.map((item, idx) =>
                      item === 'ellipsis' ? (
                        <span key={`el-${idx}`} className="px-1.5 text-slate-400 font-bold">
                          …
                        </span>
                      ) : (
                        <button
                          key={item}
                          type="button"
                          onClick={() => setTablePage(item)}
                          className={`min-w-[28px] h-7 px-2 rounded-lg border text-xs font-mono-num font-bold transition-colors cursor-pointer ${
                            item === safeTablePage
                              ? 'bg-blue-700 border-blue-700 text-white shadow-2xs'
                              : 'bg-white hover:bg-blue-50 border-slate-300 text-slate-700'
                          }`}
                        >
                          {item}
                        </button>
                      )
                    )}

                    <button
                      type="button"
                      disabled={safeTablePage >= totalTablePages}
                      onClick={() => setTablePage((p) => Math.min(totalTablePages, p + 1))}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-semibold transition-colors ${
                        safeTablePage >= totalTablePages
                          ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                          : 'bg-white hover:bg-blue-50 border-blue-300 text-blue-900 cursor-pointer'
                      }`}
                    >
                      <span>Berikutnya</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            )}
            </>
            )}
          </div>
        </>
      )}
    </div>
  );
};
