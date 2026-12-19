import { ArrivalSchedule, CoalTransaction } from '../types/coal';
import { extractRitNumberFromText } from './ritUtils';
import { DEFAULT_SCHEDULE_WEIGHT_KG } from './scheduleWeightUtils';
import { normalizeSupplierName } from './supplierUtils';

export function mapTransactionStatusToScheduleStatus(
  txStatus: CoalTransaction['status']
): ArrivalSchedule['status'] {
  if (txStatus === 'GATE_IN') return 'ARRIVED_GATE';
  if (txStatus === 'QC_CHECK') return 'BONGKAR';
  return txStatus;
}

export function normalizeRitRemarksFormat(remarks?: string): string {
  if (!remarks) return '';
  return remarks
    .trim()
    .replace(/\bRIT\s+KE\s*-\s*(\d+)\b/gi, 'RIT KE-$1')
    .replace(/\s{2,}/g, ' ');
}

function extractValidDateKey(raw?: string): string {
  if (!raw) return '';
  const key = raw.trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(key) ? key : '';
}

export function getBackdateScheduleId(txId: string): string {
  const suffix = (txId || '')
    .replace(/^tx-backdate-/i, '')
    .replace(/[^a-zA-Z0-9_-]/g, '-');
  return `SCH-BD-${suffix || Date.now()}`.slice(0, 128);
}

export function createScheduleFromBackdateTransaction(
  tx: CoalTransaction,
  scheduleId: string = getBackdateScheduleId(tx.id)
): ArrivalSchedule {
  const etaDate =
    extractValidDateKey(tx.scheduledDeliveryDate) ||
    extractValidDateKey(tx.suratJalanDate) ||
    extractValidDateKey(tx.gateInTime) ||
    new Date().toISOString().slice(0, 10);
  const ritNum = extractRitNumberFromText(tx.ritRemarks || tx.ritCategory) || 1;
  const nowIso = tx.updatedAt || tx.createdAt || new Date().toISOString();

  return {
    id: scheduleId,
    poId: tx.poId,
    poNumber: tx.poNumber,
    supplierName: normalizeSupplierName(tx.supplierName) || tx.supplierName,
    etaDateTime: etaDate,
    estimatedTonnage: DEFAULT_SCHEDULE_WEIGHT_KG,
    estimatedTruckCount: 1,
    originMine: tx.assignedStockpile || tx.unloadingStockpile || 'Gudang Batubara',
    status: mapTransactionStatusToScheduleStatus(tx.status),
    remarks:
      normalizeRitRemarksFormat(tx.ritRemarks) || `PENGIRIMAN BATUBARA RIT KE-${ritNum}`,
    createdAt: tx.createdAt || nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Memastikan setiap transaksi rit susulan (tx-backdate-*) yang belum memiliki scheduleId
 * otomatis dibuatkan & dihubungkan ke jadwal kedatangan agar jumlah jadwal & transaksi PO sinkron.
 */
export function ensureBackdateScheduleLinks(
  schedules: ArrivalSchedule[],
  transactions: CoalTransaction[],
  excludedScheduleIds: Set<string> = new Set()
): {
  schedules: ArrivalSchedule[];
  transactions: CoalTransaction[];
  addedScheduleIds: string[];
  updatedTransactionIds: string[];
} {
  if (transactions.length === 0) {
    return {
      schedules,
      transactions,
      addedScheduleIds: [],
      updatedTransactionIds: [],
    };
  }

  const existingScheduleIds = new Set(schedules.map((s) => s.id));
  const addedSchedules: ArrivalSchedule[] = [];
  const addedScheduleIds: string[] = [];
  const updatedTransactionIds: string[] = [];
  const nowIso = new Date().toISOString();

  const nextTransactions = transactions.map((tx) => {
    const isBackdateTx =
      tx.id.startsWith('tx-backdate-') && tx.status !== 'REJECTED';
    if (!isBackdateTx || tx.scheduleId) {
      return tx;
    }

    const targetSchId = getBackdateScheduleId(tx.id);
    if (excludedScheduleIds.has(targetSchId)) {
      return tx;
    }

    if (!existingScheduleIds.has(targetSchId)) {
      const synthesized = createScheduleFromBackdateTransaction(tx, targetSchId);
      addedSchedules.push(synthesized);
      addedScheduleIds.push(targetSchId);
      existingScheduleIds.add(targetSchId);
    }

    updatedTransactionIds.push(tx.id);
    return {
      ...tx,
      scheduleId: targetSchId,
      updatedAt: nowIso,
    };
  });

  if (addedSchedules.length === 0 && updatedTransactionIds.length === 0) {
    return {
      schedules,
      transactions,
      addedScheduleIds: [],
      updatedTransactionIds: [],
    };
  }

  return {
    schedules: [...addedSchedules, ...schedules],
    transactions: nextTransactions,
    addedScheduleIds,
    updatedTransactionIds,
  };
}

/**
 * Menjaga konsistensi jadwal kedatangan (status, tanggal ETA, dan format RIT)
 * terhadap transaksi operasional yang sudah terhubung agar tidak terjadi selisih
 * tanggal atau status tertinggal saat sinkronisasi multi-perangkat.
 */
export function reconcileSchedulesWithTransactions(
  schedules: ArrivalSchedule[],
  transactions: CoalTransaction[]
): { items: ArrivalSchedule[]; changedIds: string[] } {
  if (schedules.length === 0) {
    return { items: schedules, changedIds: [] };
  }

  const txByScheduleId = new Map<string, CoalTransaction>();
  transactions.forEach((tx) => {
    if (!tx.scheduleId) return;
    const existing = txByScheduleId.get(tx.scheduleId);
    if (!existing) {
      txByScheduleId.set(tx.scheduleId, tx);
      return;
    }
    const existingTime = new Date(existing.updatedAt || existing.gateInTime || 0).getTime() || 0;
    const nextTime = new Date(tx.updatedAt || tx.gateInTime || 0).getTime() || 0;
    if (nextTime >= existingTime) {
      txByScheduleId.set(tx.scheduleId, tx);
    }
  });

  const changedIds: string[] = [];
  const nowIso = new Date().toISOString();

  const items = schedules.map((sch) => {
    const isLocked = Boolean(sch.isLocked);
    let nextStatus = sch.status;
    let nextEta = sch.etaDateTime;
    let nextRemarks = isLocked ? (sch.remarks || '') : normalizeRitRemarksFormat(sch.remarks);
    let dirty = !isLocked && nextRemarks !== (sch.remarks || '');

    const linkedTx = txByScheduleId.get(sch.id);
    if (linkedTx && sch.status !== 'CANCELLED') {
      const expectedStatus = mapTransactionStatusToScheduleStatus(linkedTx.status);
      if (nextStatus !== expectedStatus) {
        nextStatus = expectedStatus;
        dirty = true;
      }

      if (!isLocked) {
        const txDateKey =
          extractValidDateKey(linkedTx.scheduledDeliveryDate) ||
          extractValidDateKey(linkedTx.suratJalanDate);
        const schEtaKey = extractValidDateKey(sch.etaDateTime);
        if (txDateKey && schEtaKey !== txDateKey) {
          nextEta = txDateKey;
          dirty = true;
        }

        const txRitNum = extractRitNumberFromText(linkedTx.ritCategory || linkedTx.ritRemarks);
        const schRitNum = extractRitNumberFromText(nextRemarks);
        if (
          txRitNum &&
          schRitNum &&
          txRitNum !== schRitNum &&
          /^PENGIRIMAN\s+BATUBARA\s+RIT\s+KE-\d+$/i.test(nextRemarks)
        ) {
          nextRemarks = `PENGIRIMAN BATUBARA RIT KE-${txRitNum}`;
          dirty = true;
        }
      }
    }

    if (!dirty) return sch;

    changedIds.push(sch.id);
    return {
      ...sch,
      status: nextStatus,
      etaDateTime: nextEta,
      remarks: nextRemarks,
      updatedAt: nowIso,
    };
  });

  return { items, changedIds };
}
