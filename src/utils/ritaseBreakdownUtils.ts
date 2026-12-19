import { ArrivalSchedule, CoalTransaction, PurchaseOrder } from '../types/coal';
import { normalizeSupplierName } from './supplierUtils';

export interface VendorRitaseBreakdown {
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

export interface RitaseSummaryMetrics {
  totalTons: number;
  totalTrucks: number;
  completedTrucks: number;
  inProgressTrucks: number;
  avgTonsPerTruck: number;
}

export const getTransactionNettoTon = (tx: CoalTransaction): number => {
  if (typeof tx.nettoTons === 'number' && tx.nettoTons > 0) return tx.nettoTons;
  if (typeof tx.nettoWeight === 'number' && tx.nettoWeight > 0) return tx.nettoWeight / 1000;
  if (
    typeof tx.grossWeight === 'number' &&
    typeof tx.tareWeight === 'number' &&
    tx.grossWeight > tx.tareWeight
  ) {
    return (tx.grossWeight - tx.tareWeight) / 1000;
  }
  if (typeof tx.suratJalanWeight === 'number' && tx.suratJalanWeight > 0) {
    return tx.suratJalanWeight / 1000;
  }
  return 0;
};

export const computeRitaseSummary = (transactions: CoalTransaction[]): RitaseSummaryMetrics => {
  const totalTons = Number(
    transactions.reduce((acc, curr) => acc + getTransactionNettoTon(curr), 0).toFixed(2)
  );
  const totalTrucks = transactions.length;
  const completedTrucks = transactions.filter((t) => t.status === 'COMPLETED').length;
  const inProgressTrucks = totalTrucks - completedTrucks;
  const avgTonsPerTruck = totalTrucks > 0 ? Number((totalTons / totalTrucks).toFixed(2)) : 0;

  return {
    totalTons,
    totalTrucks,
    completedTrucks,
    inProgressTrucks,
    avgTonsPerTruck,
  };
};

export const computeVendorRitaseBreakdown = (
  transactions: CoalTransaction[],
  schedules: ArrivalSchedule[],
  purchaseOrders: PurchaseOrder[],
  selectedSupplierFilter: string = 'ALL'
): VendorRitaseBreakdown[] => {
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

  transactions.forEach((tx) => {
    const entry = getOrCreate(tx.supplierName);
    entry.txs.push(tx);
    if (tx.poNumber && tx.poNumber.trim()) {
      entry.poNumbers.add(tx.poNumber.trim());
    }
  });

  schedules.forEach((sch) => {
    if (sch.status === 'CANCELLED') return;
    const normalizedVendor = normalizeSupplierName(sch.supplierName);
    if (selectedSupplierFilter !== 'ALL' && normalizedVendor !== selectedSupplierFilter) {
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
};
