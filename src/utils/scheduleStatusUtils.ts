import { ArrivalSchedule, CoalTransaction } from '../types/coal';

export function getLocalTodayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function extractScheduleEtaDateKey(raw?: string): string {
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
}

export function getLinkedTransactionForSchedule(
  sch: ArrivalSchedule,
  transactions: CoalTransaction[]
): CoalTransaction | undefined {
  return transactions.find((tx) => tx.scheduleId === sch.id);
}

// Status kedatangan efektif (otomatis mengikuti transaksi operasional & perbandingan Tgl ETA vs hari ini)
export function getEffectiveScheduleStatus(
  sch: ArrivalSchedule,
  transactions: CoalTransaction[],
  todayDateKey: string = getLocalTodayDateKey()
): string {
  if (sch.status === 'CANCELLED') return 'CANCELLED';
  const linkedTx = getLinkedTransactionForSchedule(sch, transactions);
  if (linkedTx) {
    if (linkedTx.status === 'GATE_IN') return 'ARRIVED_GATE';
    if (linkedTx.status === 'QC_CHECK') return 'BONGKAR';
    return linkedTx.status;
  }
  if (
    sch.status &&
    sch.status !== 'ON_WAY' &&
    sch.status !== 'SCHEDULED' &&
    sch.status !== 'OVERDUE'
  ) {
    return sch.status;
  }
  const etaKey = extractScheduleEtaDateKey(sch.etaDateTime);
  if (etaKey) {
    if (etaKey < todayDateKey) return 'OVERDUE';
    if (etaKey === todayDateKey) return 'ON_WAY';
    return 'SCHEDULED';
  }
  if (sch.status === 'OVERDUE') return 'OVERDUE';
  return sch.status || 'SCHEDULED';
}
