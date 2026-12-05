import { PurchaseOrder, ArrivalSchedule, CoalTransaction } from '../types/coal';
import { normalizeSupplierName } from './supplierUtils';

export const MIN_PO_OUTSTANDING_KG = 33000;

export interface PoOperationalSummary {
  po: PurchaseOrder;
  totalScheduledRits: number;
  completedRits: number;
  inProgressTxCount: number;
  pendingScheduleCount: number;
  remainingRits: number;
  actualNettoKg: number;
  remainingKg: number;
  progressPct: number;
  isActivePo: boolean;
  isClosedByQuota: boolean;
  isClosedByAllRitsDone: boolean;
  isWaitProgressPo: boolean;
  isOnProgressPo: boolean;
  displayStatus: string;
  hasOnProgressDelivery: boolean;
  isActiveOrOnProgress: boolean;
}

const getTxActualNettoKg = (tx: CoalTransaction): number => {
  if (typeof tx.nettoWeight === 'number' && tx.nettoWeight > 0) return tx.nettoWeight;
  if (
    typeof tx.grossWeight === 'number' &&
    typeof tx.tareWeight === 'number' &&
    tx.grossWeight > tx.tareWeight
  ) {
    return tx.grossWeight - tx.tareWeight;
  }
  return Math.round((tx.nettoTons || 0) * 1000);
};

export function computePoOperationalSummary(
  po: PurchaseOrder,
  schedules: ArrivalSchedule[],
  transactions: CoalTransaction[]
): PoOperationalSummary {
  const poNumNorm = (po.poNumber || '').trim().toUpperCase();
  const poSupNorm = normalizeSupplierName(po.supplierName).toUpperCase();

  const poSchedules = schedules.filter((s) => {
    if (s.status === 'CANCELLED') return false;
    if (s.poId === po.id) return true;
    const sPoNum = (s.poNumber || '').trim().toUpperCase();
    const sSup = normalizeSupplierName(s.supplierName).toUpperCase();
    return Boolean(
      poNumNorm && sPoNum === poNumNorm && (!poSupNorm || !sSup || sSup === poSupNorm)
    );
  });

  const poTransactions = transactions.filter((t) => {
    if (t.status === 'REJECTED') return false;
    if (t.poId === po.id) return true;
    const tPoNum = (t.poNumber || '').trim().toUpperCase();
    const tSup = normalizeSupplierName(t.supplierName).toUpperCase();
    return Boolean(
      poNumNorm && tPoNum === poNumNorm && (!poSupNorm || !tSup || tSup === poSupNorm)
    );
  });

  const completedScheduleIds = new Set<string>();
  poSchedules.forEach((s) => {
    if (s.status === 'COMPLETED') {
      completedScheduleIds.add(s.id);
    }
  });

  let unlinkedCompletedTxCount = 0;
  let inProgressTxCount = 0;
  let matchedNettoCount = 0;
  let totalNettoKg = 0;

  poTransactions.forEach((t) => {
    const nettoKg = getTxActualNettoKg(t);
    if (nettoKg > 0) {
      matchedNettoCount += 1;
      totalNettoKg += nettoKg;
    }

    if (t.status === 'COMPLETED') {
      if (t.scheduleId && poSchedules.some((s) => s.id === t.scheduleId)) {
        completedScheduleIds.add(t.scheduleId);
      } else {
        unlinkedCompletedTxCount += 1;
      }
    } else {
      inProgressTxCount += 1;
    }
  });

  const targetQtyKg = Math.max(0, Number(po.targetTonnage || 0));
  const actualNettoKg =
    matchedNettoCount > 0 ? totalNettoKg : Math.max(0, Number(po.receivedTonnage || 0));
  const rawRemainingKg = targetQtyKg - actualNettoKg;

  const totalScheduledRits = poSchedules.length;
  const completedRits = completedScheduleIds.size + unlinkedCompletedTxCount;
  const pendingScheduleCount = poSchedules.filter((s) => !completedScheduleIds.has(s.id)).length;
  const remainingRits = Math.max(0, totalScheduledRits - completedRits);
  const remainingKg = Math.max(0, rawRemainingKg);
  const progressPct = targetQtyKg > 0 ? (actualNettoKg / targetQtyKg) * 100 : 0;

  const isClosedByAllRitsDone =
    po.status === 'ACTIVE' &&
    totalScheduledRits > 0 &&
    completedRits >= totalScheduledRits &&
    inProgressTxCount === 0;
  const isClosedByQuota =
    po.status === 'CLOSED' ||
    isClosedByAllRitsDone ||
    (po.status === 'ACTIVE' && targetQtyKg > 0 && rawRemainingKg < MIN_PO_OUTSTANDING_KG);
  const isActivePo = po.status === 'ACTIVE' && !isClosedByQuota;
  const isOnProgressPo = isActivePo && progressPct > 0;
  const isWaitProgressPo = isActivePo && progressPct <= 0;
  const displayStatus = isClosedByQuota
    ? 'Close PO'
    : isOnProgressPo
      ? 'On Progress'
      : isWaitProgressPo
        ? 'Wait Progress'
        : po.status;
  const hasOnProgressDelivery = inProgressTxCount > 0 || pendingScheduleCount > 0;
  const isActiveOrOnProgress = isActivePo || hasOnProgressDelivery;

  return {
    po,
    totalScheduledRits,
    completedRits,
    inProgressTxCount,
    pendingScheduleCount,
    remainingRits,
    actualNettoKg,
    remainingKg,
    progressPct,
    isActivePo,
    isClosedByQuota,
    isClosedByAllRitsDone,
    isWaitProgressPo,
    isOnProgressPo,
    displayStatus,
    hasOnProgressDelivery,
    isActiveOrOnProgress,
  };
}
