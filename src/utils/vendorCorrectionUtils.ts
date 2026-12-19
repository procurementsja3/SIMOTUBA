import { PurchaseOrder, ArrivalSchedule, CoalTransaction } from '../types/coal';
import { normalizeSupplierName } from './supplierUtils';
import { extractRitNumberFromText } from './ritUtils';

const TARGET_VENDOR_NAME = normalizeSupplierName('BORNEO BARA ABADI, CV');
const TARGET_PLATE_NORMALIZED = 'L9837UM';
const TARGET_DATE_KEY = '2026-12-13';
const TARGET_WEEK_START = '2026-12-07';
const TARGET_WEEK_END = '2026-12-13';
const TARGET_RIT_NUMBER = 5;

const normalizePlate = (raw?: string | null): string =>
  (raw || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();

const isRajawaliName = (raw?: string | null): boolean =>
  (raw || '').toUpperCase().includes('RAJAWALI');

const isBorneoName = (raw?: string | null): boolean =>
  normalizeSupplierName(raw).toUpperCase().includes('BORNEO BARA ABADI');

const getDateKey = (raw?: string | null): string => {
  if (!raw) return '';
  const s = raw.trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
};

const getTxNettoKg = (tx: CoalTransaction): number => {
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

const isTargetTxDate = (tx: CoalTransaction): boolean =>
  getDateKey(tx.scheduledDeliveryDate) === TARGET_DATE_KEY ||
  getDateKey(tx.suratJalanDate) === TARGET_DATE_KEY ||
  getDateKey(tx.gateInTime) === TARGET_DATE_KEY ||
  getDateKey(tx.gateOutTime) === TARGET_DATE_KEY ||
  getDateKey(tx.weighOutTime) === TARGET_DATE_KEY;

const isTargetWeightApprox = (tx: CoalTransaction): boolean => {
  const nettoKg = getTxNettoKg(tx);
  return nettoKg >= 34900 && nettoKg <= 35050;
};

const isTargetScheduleCandidate = (
  sch: ArrivalSchedule,
  rajawaliPoIds: Set<string>,
  rajawaliPoNumbers: Set<string>
): boolean => {
  if (sch.status === 'CANCELLED') return false;
  const schPoNum = (sch.poNumber || '').trim().toUpperCase();
  const pointsToRajawaliPo =
    Boolean(sch.poId && rajawaliPoIds.has(sch.poId)) ||
    Boolean(schPoNum && rajawaliPoNumbers.has(schPoNum));
  if (!isRajawaliName(sch.supplierName) && !pointsToRajawaliPo) return false;
  if (getDateKey(sch.etaDateTime) !== TARGET_DATE_KEY) return false;
  const ritNum = extractRitNumberFromText(sch.remarks);
  return ritNum === TARGET_RIT_NUMBER;
};

const selectTargetBorneoPo = (
  currentPoId: string | undefined,
  currentPoNumber: string | undefined,
  purchaseOrders: PurchaseOrder[],
  schedules: ArrivalSchedule[],
  transactions: CoalTransaction[]
): PurchaseOrder | null => {
  const borneoPos = purchaseOrders.filter((po) => isBorneoName(po.supplierName));
  if (borneoPos.length === 0) return null;

  // 1. Jika PO yang sudah terhubung memang sudah milik BORNEO BARA ABADI, CV, pertahankan PO tersebut.
  const normCurPoNum = (currentPoNumber || '').trim().toUpperCase();
  const alreadyBorneo = borneoPos.find(
    (po) =>
      (currentPoId && po.id === currentPoId) ||
      (normCurPoNum && (po.poNumber || '').trim().toUpperCase() === normCurPoNum)
  );
  if (alreadyBorneo) return alreadyBorneo;

  const hasPoRit = (po: PurchaseOrder, ritNum: number): boolean => {
    const pNum = (po.poNumber || '').trim().toUpperCase();
    const matchSch = schedules.some((s) => {
      if (s.status === 'CANCELLED') return false;
      const samePo =
        (po.id && s.poId === po.id) ||
        (pNum && (s.poNumber || '').trim().toUpperCase() === pNum);
      return samePo && extractRitNumberFromText(s.remarks) === ritNum;
    });
    if (matchSch) return true;
    return transactions.some((t) => {
      if (t.status === 'REJECTED') return false;
      const samePo =
        (po.id && t.poId === po.id) ||
        (pNum && (t.poNumber || '').trim().toUpperCase() === pNum);
      return samePo && extractRitNumberFromText(t.ritRemarks || t.ritCategory) === ritNum;
    });
  };

  const hasWeek50Schedule = (po: PurchaseOrder): boolean => {
    const pNum = (po.poNumber || '').trim().toUpperCase();
    return schedules.some((s) => {
      if (s.status === 'CANCELLED') return false;
      const samePo =
        (po.id && s.poId === po.id) ||
        (pNum && (s.poNumber || '').trim().toUpperCase() === pNum);
      if (!samePo) return false;
      const d = getDateKey(s.etaDateTime);
      return Boolean(d && d >= TARGET_WEEK_START && d <= TARGET_WEEK_END);
    });
  };

  // 2. Prioritaskan PO Borneo yang memiliki RIT KE-4 / KE-6 namun belum memiliki RIT KE-5
  const byAdjacentRit = borneoPos.filter(
    (po) => !hasPoRit(po, TARGET_RIT_NUMBER) && (hasPoRit(po, 4) || hasPoRit(po, 6))
  );
  if (byAdjacentRit.length === 1) return byAdjacentRit[0];

  // 3. Prioritaskan PO Borneo yang punya jadwal di Week 50 (07/12 - 13/12/2026) dan belum punya RIT KE-5
  const byWeek50 = (byAdjacentRit.length > 0 ? byAdjacentRit : borneoPos).filter(
    (po) => !hasPoRit(po, TARGET_RIT_NUMBER) && hasWeek50Schedule(po)
  );
  if (byWeek50.length > 0) {
    return [...byWeek50].sort((a, b) =>
      (b.contractDate || b.createdAt || '').localeCompare(a.contractDate || a.createdAt || '')
    )[0];
  }

  // 4. Fallback: PO Borneo aktif terbaru dengan contractDate <= 2026-12-13
  const eligible = borneoPos.filter((po) => {
    const cDate = getDateKey(po.contractDate);
    return !cDate || cDate <= TARGET_DATE_KEY;
  });
  const pool = eligible.length > 0 ? eligible : borneoPos;
  return [...pool].sort((a, b) => {
    if (a.status !== b.status) {
      if (a.status === 'ACTIVE') return -1;
      if (b.status === 'ACTIVE') return 1;
    }
    return (b.contractDate || b.createdAt || '').localeCompare(a.contractDate || a.createdAt || '');
  })[0];
};

/**
 * Mengoreksi data kiriman tanggal 13/12/2026 (Week 50, RIT KE-5, Nopol L 9837 UM, 34.99 T)
 * yang sebelumnya tercatat sebagai RAJAWALI BARA MAKMUR, PT menjadi BORNEO BARA ABADI, CV,
 * sekaligus mengalihkan referensi PO jika sebelumnya tertaut ke PO Rajawali agar seluruh
 * perhitungan tonase, sisa kuota, dan ritase PO otomatis tersinkronisasi ulang.
 */
export function reconcileBorneoL9837UmCorrection(
  purchaseOrders: PurchaseOrder[],
  schedules: ArrivalSchedule[],
  transactions: CoalTransaction[],
  nowIso: string = new Date().toISOString()
): {
  purchaseOrders: PurchaseOrder[];
  schedules: ArrivalSchedule[];
  transactions: CoalTransaction[];
  changedPoIds: string[];
  changedScheduleIds: string[];
  changedTransactionIds: string[];
} {
  if (schedules.length === 0 && transactions.length === 0) {
    return {
      purchaseOrders,
      schedules,
      transactions,
      changedPoIds: [],
      changedScheduleIds: [],
      changedTransactionIds: [],
    };
  }

  const rajawaliPoIds = new Set<string>();
  const rajawaliPoNumbers = new Set<string>();
  purchaseOrders.forEach((po) => {
    if (isRajawaliName(po.supplierName)) {
      if (po.id) rajawaliPoIds.add(po.id);
      const num = (po.poNumber || '').trim().toUpperCase();
      if (num) rajawaliPoNumbers.add(num);
    }
  });

  const lockedScheduleIds = new Set(
    schedules.filter((s) => s.isLocked).map((s) => s.id)
  );
  const scheduleById = new Map(schedules.map((s) => [s.id, s]));

  const targetTxIds = new Set<string>();
  const targetSchIds = new Set<string>();

  // Cari transaksi target: L 9837 UM + 13/12/2026 + ~34.99 T + masih berlabel RAJAWALI atau masih tertaut ke PO RAJAWALI
  transactions.forEach((tx) => {
    if (tx.status === 'REJECTED') return;
    if (tx.scheduleId && lockedScheduleIds.has(tx.scheduleId)) return;
    const txPoNum = (tx.poNumber || '').trim().toUpperCase();
    const pointsToRajawaliPo =
      Boolean(tx.poId && rajawaliPoIds.has(tx.poId)) ||
      Boolean(txPoNum && rajawaliPoNumbers.has(txPoNum));
    if (!isRajawaliName(tx.supplierName) && !pointsToRajawaliPo) return;
    if (normalizePlate(tx.vehiclePlate) !== TARGET_PLATE_NORMALIZED) return;
    if (isTargetTxDate(tx) && isTargetWeightApprox(tx)) {
      targetTxIds.add(tx.id);
      if (tx.scheduleId && !lockedScheduleIds.has(tx.scheduleId)) {
        targetSchIds.add(tx.scheduleId);
      }
    }
  });

  // Cari jadwal target HANYA jika tidak terkunci dan memang terhubung ke transaksi nopol L 9837 UM
  schedules.forEach((sch) => {
    if (sch.isLocked || targetSchIds.has(sch.id)) return;
    if (!isTargetScheduleCandidate(sch, rajawaliPoIds, rajawaliPoNumbers)) return;
    const linkedTxs = transactions.filter((t) => t.scheduleId === sch.id && t.status !== 'REJECTED');
    if (
      linkedTxs.some((t) => normalizePlate(t.vehiclePlate) === TARGET_PLATE_NORMALIZED)
    ) {
      targetSchIds.add(sch.id);
      linkedTxs.forEach((t) => {
        const tPoNum = (t.poNumber || '').trim().toUpperCase();
        const tPointsToRajawaliPo =
          Boolean(t.poId && rajawaliPoIds.has(t.poId)) ||
          Boolean(tPoNum && rajawaliPoNumbers.has(tPoNum));
        if (
          isRajawaliName(t.supplierName) ||
          tPointsToRajawaliPo ||
          normalizePlate(t.vehiclePlate) === TARGET_PLATE_NORMALIZED
        ) {
          targetTxIds.add(t.id);
        }
      });
    }
  });

  // Jika jadwal sudah teridentifikasi tetapi transaksinya tidak tertaut via scheduleId,
  // tetap cocokkan transaksi L 9837 UM tanggal 13/12/2026 (~34.99 T) yang tidak terkunci
  if (targetSchIds.size > 0 && targetTxIds.size === 0) {
    transactions.forEach((tx) => {
      if (tx.status === 'REJECTED') return;
      if (tx.scheduleId && lockedScheduleIds.has(tx.scheduleId)) return;
      if (normalizePlate(tx.vehiclePlate) !== TARGET_PLATE_NORMALIZED) return;
      if (isTargetTxDate(tx) && isTargetWeightApprox(tx)) {
        targetTxIds.add(tx.id);
      }
    });
  }

  // Pastikan jadwal yang terkunci tidak pernah ikut berubah
  for (const schId of Array.from(targetSchIds)) {
    if (scheduleById.get(schId)?.isLocked) {
      targetSchIds.delete(schId);
    }
  }

  if (targetTxIds.size === 0 && targetSchIds.size === 0) {
    return {
      purchaseOrders,
      schedules,
      transactions,
      changedPoIds: [],
      changedScheduleIds: [],
      changedTransactionIds: [],
    };
  }

  const seedSch = schedules.find((s) => targetSchIds.has(s.id));
  const seedTx = transactions.find((t) => targetTxIds.has(t.id));
  const currentPoId = seedTx?.poId || seedSch?.poId;
  const currentPoNumber = seedTx?.poNumber || seedSch?.poNumber;

  const targetBorneoPo = selectTargetBorneoPo(
    currentPoId,
    currentPoNumber,
    purchaseOrders,
    schedules,
    transactions
  );

  const changedScheduleIds: string[] = [];
  const changedTransactionIds: string[] = [];
  const movedKgByOldPoId = new Map<string, number>();

  const nextSchedules = schedules.map((sch) => {
    if (sch.isLocked || !targetSchIds.has(sch.id)) return sch;
    const nextPoId = targetBorneoPo ? targetBorneoPo.id : sch.poId;
    const nextPoNumber = targetBorneoPo ? targetBorneoPo.poNumber : sch.poNumber;
    if (
      sch.supplierName === TARGET_VENDOR_NAME &&
      sch.poId === nextPoId &&
      sch.poNumber === nextPoNumber
    ) {
      return sch;
    }
    changedScheduleIds.push(sch.id);
    return {
      ...sch,
      supplierName: TARGET_VENDOR_NAME,
      poId: nextPoId,
      poNumber: nextPoNumber,
      updatedAt: nowIso,
    };
  });

  const nextTransactions = transactions.map((tx) => {
    if (!targetTxIds.has(tx.id)) return tx;
    const nextPoId = targetBorneoPo ? targetBorneoPo.id : tx.poId;
    const nextPoNumber = targetBorneoPo ? targetBorneoPo.poNumber : tx.poNumber;
    if (
      tx.supplierName === TARGET_VENDOR_NAME &&
      tx.poId === nextPoId &&
      tx.poNumber === nextPoNumber
    ) {
      return tx;
    }
    if (tx.poId && nextPoId && tx.poId !== nextPoId) {
      const movedKg = getTxNettoKg(tx);
      if (movedKg > 0) {
        movedKgByOldPoId.set(tx.poId, (movedKgByOldPoId.get(tx.poId) || 0) + movedKg);
      }
    }
    changedTransactionIds.push(tx.id);
    return {
      ...tx,
      supplierName: TARGET_VENDOR_NAME,
      poId: nextPoId,
      poNumber: nextPoNumber,
      updatedAt: nowIso,
    };
  });

  // Sesuaikan fallback receivedTonnage untuk PO lama bila setelah pemindahan tidak ada transaksi tersisa
  const changedPoIds: string[] = [];
  const nextPurchaseOrders =
    movedKgByOldPoId.size === 0
      ? purchaseOrders
      : purchaseOrders.map((po) => {
          const movedKg = movedKgByOldPoId.get(po.id) || 0;
          if (movedKg <= 0) return po;
          const remainingTxCount = nextTransactions.filter(
            (t) => t.status !== 'REJECTED' && t.poId === po.id && getTxNettoKg(t) > 0
          ).length;
          if (remainingTxCount > 0) {
            // reconcilePurchaseOrdersAutoClose akan menghitung ulang secara eksak dari transaksi tersisa
            return po;
          }
          const nextRec = Math.max(0, Math.round(Number(po.receivedTonnage || 0) - movedKg));
          if (nextRec === Math.round(Number(po.receivedTonnage || 0))) return po;
          changedPoIds.push(po.id);
          return {
            ...po,
            receivedTonnage: nextRec,
            updatedAt: nowIso,
          };
        });

  return {
    purchaseOrders: nextPurchaseOrders,
    schedules: nextSchedules,
    transactions: nextTransactions,
    changedPoIds,
    changedScheduleIds,
    changedTransactionIds,
  };
}
