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
  hasMatchedTxNetto: boolean;
  actualNettoKg: number;
  remainingKg: number;
  progressPct: number;
  tolerancePct: number;
  minClosePct: number;
  hasReachedMinTolerancePct: boolean;
  isActivePo: boolean;
  isClosedByQuota: boolean;
  isClosedByAllRitsDone: boolean;
  isWaitProgressPo: boolean;
  isOnProgressPo: boolean;
  isVendorShiftedToOtherPo: boolean;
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

const parseActivityMs = (raw?: string | null): number => {
  if (!raw) return 0;
  const ms = new Date(raw).getTime();
  return Number.isFinite(ms) ? ms : 0;
};

const normalizeCompanyKey = (raw?: string | null): string => {
  const base = normalizeSupplierName(raw).toUpperCase();
  if (!base) return '';
  return base
    .replace(/\b(PT|CV|UD|TBK|PD|FA)\b\.?/gi, ' ')
    .replace(/[.,/\\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

export function computePoOperationalSummary(
  po: PurchaseOrder,
  schedules: ArrivalSchedule[],
  transactions: CoalTransaction[]
): PoOperationalSummary {
  const poNumNorm = (po.poNumber || '').trim().toUpperCase();
  const poSupNorm = normalizeCompanyKey(po.supplierName);

  const isSamePoRef = (itemPoId?: string | null, itemPoNumber?: string | null): boolean => {
    if (po.id && itemPoId && itemPoId === po.id) return true;
    const itemNumNorm = (itemPoNumber || '').trim().toUpperCase();
    return Boolean(poNumNorm && itemNumNorm && itemNumNorm === poNumNorm);
  };

  const poSchedules = schedules.filter((s) => {
    if (s.status === 'CANCELLED') return false;
    if (po.id && s.poId === po.id) return true;
    const sPoNum = (s.poNumber || '').trim().toUpperCase();
    const sSup = normalizeCompanyKey(s.supplierName);
    return Boolean(
      poNumNorm && sPoNum === poNumNorm && (!poSupNorm || !sSup || sSup === poSupNorm)
    );
  });

  const poTransactions = transactions.filter((t) => {
    if (t.status === 'REJECTED') return false;
    if (po.id && t.poId === po.id) return true;
    const tPoNum = (t.poNumber || '').trim().toUpperCase();
    const tSup = normalizeCompanyKey(t.supplierName);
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
  let thisPoLatestActivityMs = 0;

  poSchedules.forEach((s) => {
    const ms = parseActivityMs(s.etaDateTime || s.createdAt);
    if (ms > thisPoLatestActivityMs) thisPoLatestActivityMs = ms;
  });

  poTransactions.forEach((t) => {
    const ms = parseActivityMs(t.gateOutTime || t.weighOutTime || t.gateInTime || t.createdAt);
    if (ms > thisPoLatestActivityMs) thisPoLatestActivityMs = ms;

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
  const pendingScheduleCount = poSchedules.filter((s) => !completedScheduleIds.has(s.id)).length;
  // Cegah penghitungan ganda ketika seluruh jadwal sudah berstatus COMPLETED
  // namun ada transaksi selesai dengan scheduleId kosong/lama/tidak tertaut ke jadwal aktif
  const effectiveUnlinkedCompletedCount =
    totalScheduledRits > 0
      ? Math.min(pendingScheduleCount, unlinkedCompletedTxCount)
      : unlinkedCompletedTxCount;
  const completedRits = completedScheduleIds.size + effectiveUnlinkedCompletedCount;
  const remainingRits = Math.max(0, totalScheduledRits - completedRits);
  const remainingKg = Math.max(0, rawRemainingKg);
  const progressPct = targetQtyKg > 0 ? (actualNettoKg / targetQtyKg) * 100 : 0;

  const tolerancePct = Number(po.tolerancePercentage) > 0 ? Number(po.tolerancePercentage) : 5;
  const minClosePct = Math.max(0, 100 - tolerancePct);
  const hasReachedMinTolerancePct = targetQtyKg > 0 && progressPct >= minClosePct;
  const hasInsufficientRemainingQuota = targetQtyKg > 0 && rawRemainingKg < MIN_PO_OUTSTANDING_KG;

  const isClosedByAllRitsDone =
    po.status === 'ACTIVE' &&
    totalScheduledRits > 0 &&
    pendingScheduleCount === 0 &&
    completedRits >= totalScheduledRits &&
    inProgressTxCount === 0 &&
    (hasReachedMinTolerancePct || hasInsufficientRemainingQuota);

  const isClosedByQuota =
    po.status === 'CLOSED' ||
    isClosedByAllRitsDone ||
    (po.status === 'ACTIVE' && hasInsufficientRemainingQuota);

  const isActivePo = po.status === 'ACTIVE' && !isClosedByQuota;
  const isNoActiveWorkNow = inProgressTxCount === 0 && pendingScheduleCount === 0;

  let hasVendorActivityOnOtherPo = false;
  if (isActivePo && isNoActiveWorkNow && poSupNorm) {
    hasVendorActivityOnOtherPo =
      schedules.some((s) => {
        if (s.status === 'CANCELLED') return false;
        const sSup = normalizeCompanyKey(s.supplierName);
        if (sSup !== poSupNorm) return false;
        if (!s.poId && !(s.poNumber || '').trim()) return false;
        if (isSamePoRef(s.poId, s.poNumber)) return false;
        if (s.status !== 'COMPLETED') return true;
        return parseActivityMs(s.etaDateTime || s.createdAt) > thisPoLatestActivityMs;
      }) ||
      transactions.some((t) => {
        if (t.status === 'REJECTED') return false;
        const tSup = normalizeCompanyKey(t.supplierName);
        if (tSup !== poSupNorm) return false;
        if (!t.poId && !(t.poNumber || '').trim()) return false;
        if (isSamePoRef(t.poId, t.poNumber)) return false;
        if (t.status !== 'COMPLETED') return true;
        return (
          parseActivityMs(t.gateOutTime || t.weighOutTime || t.gateInTime || t.createdAt) >
          thisPoLatestActivityMs
        );
      });
  }

  const isVendorShiftedToOtherPo = isActivePo && isNoActiveWorkNow && hasVendorActivityOnOtherPo;
  const isWaitingNextSchedule =
    isActivePo && isNoActiveWorkNow && (totalScheduledRits > 0 || hasVendorActivityOnOtherPo);

  const isWaitProgressPo = isActivePo && (progressPct <= 0 || isWaitingNextSchedule);
  const isOnProgressPo = isActivePo && !isWaitProgressPo;
  const displayStatus = isClosedByQuota
    ? 'PO Close'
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
    hasMatchedTxNetto: matchedNettoCount > 0,
    actualNettoKg,
    remainingKg,
    progressPct,
    tolerancePct,
    minClosePct,
    hasReachedMinTolerancePct,
    isActivePo,
    isClosedByQuota,
    isClosedByAllRitsDone,
    isWaitProgressPo,
    isOnProgressPo,
    isVendorShiftedToOtherPo,
    displayStatus,
    hasOnProgressDelivery,
    isActiveOrOnProgress,
  };
}

/**
 * Menentukan apakah PO berstatus ACTIVE layak otomatis ditutup (CLOSED):
 * kuota telah terpenuhi / sisa kuota < 1 rit (isClosedByQuota) dan tidak ada lagi
 * jadwal tertunda maupun truk yang sedang beroperasi.
 */
export function canAutoClosePo(summary: PoOperationalSummary): boolean {
  return (
    summary.po.status === 'ACTIVE' &&
    summary.isClosedByQuota &&
    summary.pendingScheduleCount === 0 &&
    summary.inProgressTxCount === 0
  );
}

/**
 * Mensinkronkan `receivedTonnage` PO terhadap total berat netto timbang aktual
 * dari transaksi non-REJECTED sekaligus mengubah status PO dari ACTIVE menjadi CLOSED
 * secara otomatis apabila kuota PO sudah terpenuhi / tidak memiliki sisa kuota.
 */
export function reconcilePurchaseOrdersAutoClose(
  purchaseOrders: PurchaseOrder[],
  schedules: ArrivalSchedule[],
  transactions: CoalTransaction[],
  nowIso: string = new Date().toISOString()
): { items: PurchaseOrder[]; changedIds: string[] } {
  if (purchaseOrders.length === 0) {
    return { items: purchaseOrders, changedIds: [] };
  }

  const changedIds: string[] = [];
  const items = purchaseOrders.map((po) => {
    const summary = computePoOperationalSummary(po, schedules, transactions);
    const syncedReceivedKg = summary.hasMatchedTxNetto
      ? Math.round(summary.actualNettoKg)
      : Math.max(0, Math.round(Number(po.receivedTonnage || 0)));
    const currentReceivedKg = Math.round(Number(po.receivedTonnage || 0));
    const hasReceivedChange = summary.hasMatchedTxNetto && syncedReceivedKg !== currentReceivedKg;
    const shouldAutoClose = canAutoClosePo(summary);

    if (!hasReceivedChange && !shouldAutoClose) {
      return po;
    }

    changedIds.push(po.id);
    return {
      ...po,
      receivedTonnage: syncedReceivedKg,
      ...(shouldAutoClose ? { status: 'CLOSED' as const } : {}),
      updatedAt: nowIso,
    };
  });

  return { items, changedIds };
}
