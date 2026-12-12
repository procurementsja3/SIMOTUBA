import { ArrivalSchedule, CoalTransaction, PurchaseOrder } from '../types/coal';

export interface PoQuotaCheckResult {
  poId: string;
  poNumber: string;
  supplierName: string;
  // Tolerance configuration
  tolerancePct: number;
  toleranceAllowanceKg: number;
  minAllowedWithToleranceKg: number;
  maxAllowedWithToleranceKg: number;
  // Ritase metrics
  registeredRitCount: number;
  recordedRitCount: number;
  projectedRitCount: number;
  excessRitCount: number;
  isExcessRit: boolean;
  isUnscheduledRit: boolean;
  // Qty PO metrics (Kg)
  targetQtyKg: number;
  completedReceivedKg: number;
  inProcessQtyKg: number;
  currentCommittedKg: number;
  incomingQtyKg: number;
  projectedTotalKg: number;
  remainingBeforeIncomingKg: number;
  qtyVarianceKg: number;
  qtyVariancePct: number;
  excessQtyKg: number; // Kelebihan di atas 100% Target PO
  excessOverToleranceKg: number; // Kelebihan yang melampaui batas toleransi (+tolerancePct%)
  isWithinQtyTolerance: boolean; // Dalam rentang +/- tolerancePct% dari Target PO
  isOverTargetButWithinTolerance: boolean; // > 100% Target PO namun <= 100% + tolerancePct%
  isExcessQty: boolean; // True hanya jika melampaui batas toleransi (> +tolerancePct%)
  // Scheduled total vs PO target (detects over-scheduled POs proactively)
  scheduledTotalKg: number;
  scheduledVarianceKg: number;
  scheduledVariancePct: number;
  scheduledExcessQtyKg: number;
  scheduledExcessOverToleranceKg: number;
  isScheduledOverTargetButWithinTolerance: boolean;
  isScheduledOverQty: boolean; // True hanya jika estimasi jadwal melampaui batas toleransi (> +tolerancePct%)
  // Combined flags
  hasExcessAlert: boolean;
  isWithinToleranceSafe: boolean; // Kategori masih dalam batas aman (+/- 5% toleransi PO)
  safeToleranceVariancePct: number;
  safeToleranceReferenceKg: number;
  alertReasons: string[];
}

const getTxRealizedKg = (tx: CoalTransaction): number => {
  if (typeof tx.nettoWeight === 'number' && tx.nettoWeight > 0) return tx.nettoWeight;
  if (typeof tx.nettoTons === 'number' && tx.nettoTons > 0) return Math.round(tx.nettoTons * 1000);
  if (typeof tx.grossWeight === 'number' && typeof tx.tareWeight === 'number' && tx.grossWeight > tx.tareWeight) {
    return tx.grossWeight - tx.tareWeight;
  }
  return Number(tx.suratJalanWeight || 0);
};

const getTxInProcessKg = (tx: CoalTransaction): number => {
  if (typeof tx.suratJalanWeight === 'number' && tx.suratJalanWeight > 0) return tx.suratJalanWeight;
  if (typeof tx.grossWeight === 'number' && tx.grossWeight > 0) return tx.grossWeight;
  return 0;
};

/**
 * Evaluates whether a PO has excess delivery trips (ritase) and/or excess PO tonnage (Qty PO)
 * relative to registered schedules, target PO contract tonnage, and PO tolerance (+/- 5%).
 */
export function evaluatePoQuotaStatus(
  po: PurchaseOrder,
  schedules: ArrivalSchedule[],
  transactions: CoalTransaction[],
  options?: {
    incomingWeightKg?: number;
    incomingRitCount?: number;
    hasSelectedSchedule?: boolean;
  }
): PoQuotaCheckResult {
  const incomingQtyKg = Math.max(0, Number(options?.incomingWeightKg || 0));
  const incomingRitCount = Math.max(0, Number(options?.incomingRitCount || 0));
  const tolerancePct = Number(po.tolerancePercentage) > 0 ? Number(po.tolerancePercentage) : 5;

  // Registered active schedules for this PO (excluding CANCELLED)
  const poActiveSchedules = schedules.filter(
    (s) => s.poId === po.id && s.status !== 'CANCELLED'
  );
  const registeredRitCount = poActiveSchedules.reduce(
    (sum, s) => sum + Math.max(1, Number(s.estimatedTruckCount || 1)),
    0
  );
  const scheduledTotalKg = poActiveSchedules.reduce(
    (sum, s) => sum + Math.max(0, Number(s.estimatedTonnage || 0)),
    0
  );

  // Recorded non-rejected transactions for this PO
  const poValidTxs = transactions.filter(
    (tx) => tx.poId === po.id && tx.status !== 'REJECTED'
  );
  const recordedRitCount = poValidTxs.length;
  const projectedRitCount = recordedRitCount + incomingRitCount;

  const completedTxs = poValidTxs.filter((tx) => tx.status === 'COMPLETED');
  const inProcessTxs = poValidTxs.filter((tx) => tx.status !== 'COMPLETED');

  const completedSumKg = completedTxs.reduce((sum, tx) => sum + getTxRealizedKg(tx), 0);
  const completedReceivedKg = Math.max(Number(po.receivedTonnage || 0), completedSumKg);
  const inProcessQtyKg = inProcessTxs.reduce((sum, tx) => sum + getTxInProcessKg(tx), 0);

  const targetQtyKg = Math.max(0, Number(po.targetTonnage || 0));
  const toleranceAllowanceKg =
    targetQtyKg > 0 ? Math.round(targetQtyKg * (tolerancePct / 100)) : 0;
  const minAllowedWithToleranceKg = Math.max(0, targetQtyKg - toleranceAllowanceKg);
  const maxAllowedWithToleranceKg = targetQtyKg + toleranceAllowanceKg;

  const currentCommittedKg = completedReceivedKg + inProcessQtyKg;
  const projectedTotalKg = currentCommittedKg + incomingQtyKg;
  const remainingBeforeIncomingKg = targetQtyKg - currentCommittedKg;

  const excessRitCount =
    registeredRitCount > 0 ? Math.max(0, projectedRitCount - registeredRitCount) : 0;
  const isExcessRit = excessRitCount > 0;
  const isUnscheduledRit =
    incomingRitCount > 0 && registeredRitCount === 0 && !options?.hasSelectedSchedule;

  const qtyVarianceKg = targetQtyKg > 0 ? projectedTotalKg - targetQtyKg : 0;
  const qtyVariancePct = targetQtyKg > 0 ? (qtyVarianceKg / targetQtyKg) * 100 : 0;
  const excessQtyKg = targetQtyKg > 0 ? Math.max(0, projectedTotalKg - targetQtyKg) : 0;
  const excessOverToleranceKg =
    targetQtyKg > 0 ? Math.max(0, projectedTotalKg - maxAllowedWithToleranceKg) : 0;
  const isWithinQtyTolerance =
    targetQtyKg > 0 && projectedTotalKg > 0 && Math.abs(qtyVariancePct) <= tolerancePct;
  const isOverTargetButWithinTolerance =
    targetQtyKg > 0 && excessQtyKg > 0 && excessOverToleranceKg === 0;
  // Hanya dianggap kelebihan berbahaya jika melampaui batas toleransi (+tolerancePct%)
  const isExcessQty = excessOverToleranceKg > 0;

  const scheduledVarianceKg = targetQtyKg > 0 ? scheduledTotalKg - targetQtyKg : 0;
  const scheduledVariancePct = targetQtyKg > 0 ? (scheduledVarianceKg / targetQtyKg) * 100 : 0;
  const scheduledExcessQtyKg = targetQtyKg > 0 ? Math.max(0, scheduledTotalKg - targetQtyKg) : 0;
  const scheduledExcessOverToleranceKg =
    targetQtyKg > 0 ? Math.max(0, scheduledTotalKg - maxAllowedWithToleranceKg) : 0;
  const isScheduledOverTargetButWithinTolerance =
    targetQtyKg > 0 && scheduledExcessQtyKg > 0 && scheduledExcessOverToleranceKg === 0;
  const isScheduledOverQty = scheduledExcessOverToleranceKg > 0;

  const alertReasons: string[] = [];
  if (isExcessRit) {
    alertReasons.push(
      `Kelebihan ${excessRitCount} Rit kirim (${projectedRitCount} Rit dari ${registeredRitCount} Rit terdaftar)`
    );
  } else if (isUnscheduledRit) {
    alertReasons.push(
      `Belum ada jadwal rit terdaftar pada PO ${po.poNumber} (Check-In di luar jadwal)`
    );
  }

  if (isExcessQty) {
    alertReasons.push(
      `Melebihi batas toleransi +${tolerancePct}% sebesar +${excessOverToleranceKg.toLocaleString('id-ID')} Kg (Total +${qtyVariancePct.toFixed(2)}% / +${excessQtyKg.toLocaleString('id-ID')} Kg di atas Target PO)`
    );
  } else if (incomingRitCount === 0 && isScheduledOverQty) {
    alertReasons.push(
      `Total estimasi jadwal terdaftar (${scheduledTotalKg.toLocaleString('id-ID')} Kg) melebihi batas toleransi +${tolerancePct}% sebesar +${scheduledExcessOverToleranceKg.toLocaleString('id-ID')} Kg (+${scheduledVariancePct.toFixed(2)}% vs Target PO)`
    );
  }

  const hasExcessAlert =
    isExcessRit ||
    isUnscheduledRit ||
    isExcessQty ||
    (incomingRitCount === 0 && isScheduledOverQty);

  // Tentukan referensi qty untuk kategori "Masih Dalam Batas Aman (+/- 5%)"
  const safeToleranceReferenceKg =
    incomingRitCount > 0
      ? projectedTotalKg
      : Math.max(currentCommittedKg, scheduledTotalKg);
  const safeToleranceVariancePct =
    targetQtyKg > 0 ? ((safeToleranceReferenceKg - targetQtyKg) / targetQtyKg) * 100 : 0;
  const isWithinToleranceSafe =
    !hasExcessAlert &&
    targetQtyKg > 0 &&
    safeToleranceReferenceKg > 0 &&
    Math.abs(safeToleranceVariancePct) <= tolerancePct;

  return {
    poId: po.id,
    poNumber: po.poNumber,
    supplierName: po.supplierName,
    tolerancePct,
    toleranceAllowanceKg,
    minAllowedWithToleranceKg,
    maxAllowedWithToleranceKg,
    registeredRitCount,
    recordedRitCount,
    projectedRitCount,
    excessRitCount,
    isExcessRit,
    isUnscheduledRit,
    targetQtyKg,
    completedReceivedKg,
    inProcessQtyKg,
    currentCommittedKg,
    incomingQtyKg,
    projectedTotalKg,
    remainingBeforeIncomingKg,
    qtyVarianceKg,
    qtyVariancePct,
    excessQtyKg,
    excessOverToleranceKg,
    isWithinQtyTolerance,
    isOverTargetButWithinTolerance,
    isExcessQty,
    scheduledTotalKg,
    scheduledVarianceKg,
    scheduledVariancePct,
    scheduledExcessQtyKg,
    scheduledExcessOverToleranceKg,
    isScheduledOverTargetButWithinTolerance,
    isScheduledOverQty,
    hasExcessAlert,
    isWithinToleranceSafe,
    safeToleranceVariancePct,
    safeToleranceReferenceKg,
    alertReasons,
  };
}
