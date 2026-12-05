import { ArrivalSchedule, CoalTransaction } from '../types/coal';
import { extractRitNumberFromText } from './ritUtils';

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
    let nextStatus = sch.status;
    let nextEta = sch.etaDateTime;
    let nextRemarks = normalizeRitRemarksFormat(sch.remarks);
    let dirty = nextRemarks !== (sch.remarks || '');

    const linkedTx = txByScheduleId.get(sch.id);
    if (linkedTx && sch.status !== 'CANCELLED') {
      const expectedStatus = mapTransactionStatusToScheduleStatus(linkedTx.status);
      if (nextStatus !== expectedStatus) {
        nextStatus = expectedStatus;
        dirty = true;
      }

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
