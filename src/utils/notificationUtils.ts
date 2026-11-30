import {
  ActiveTab,
  ArrivalSchedule,
  CoalOutgoingRecord,
  CoalTransaction,
  PurchaseOrder,
} from '../types/coal';
import { computePoOperationalSummary } from './poStatusUtils';
import {
  computeStockEndurance,
  loadStockSafetyConfig,
  StockSafetyConfig,
} from './stockEnduranceUtils';

export type NotificationSeverity = 'CRITICAL' | 'WARNING' | 'INFO';
export type NotificationCategory = 'STOCK' | 'SCHEDULE' | 'OPERATIONS' | 'QC' | 'PO' | 'SYNC';

export interface AppNotification {
  id: string;
  severity: NotificationSeverity;
  category: NotificationCategory;
  title: string;
  description: string;
  metaLabel: string;
  targetTab: ActiveTab;
  targetFilterId?: string;
  sortPriority: number;
}

interface BuildNotificationsInput {
  purchaseOrders: PurchaseOrder[];
  schedules: ArrivalSchedule[];
  transactions: CoalTransaction[];
  coalOutgoing: CoalOutgoingRecord[];
  pendingSheetSync?: boolean;
  safetyConfig?: StockSafetyConfig;
}

const getTxNettoKg = (tx: CoalTransaction): number => {
  if (typeof tx.nettoWeight === 'number' && Number.isFinite(tx.nettoWeight) && tx.nettoWeight > 0) {
    return tx.nettoWeight;
  }
  if (typeof tx.nettoTons === 'number' && Number.isFinite(tx.nettoTons) && tx.nettoTons > 0) {
    return Math.round(tx.nettoTons * 1000);
  }
  if (tx.grossWeight && tx.tareWeight && tx.grossWeight > tx.tareWeight) {
    return tx.grossWeight - tx.tareWeight;
  }
  return 0;
};

const getOutgoingKg = (rec: CoalOutgoingRecord): number => {
  if (typeof rec.quantityKg === 'number' && Number.isFinite(rec.quantityKg) && rec.quantityKg > 0) {
    return rec.quantityKg;
  }
  if (typeof rec.quantityTons === 'number' && Number.isFinite(rec.quantityTons) && rec.quantityTons > 0) {
    return Math.round(rec.quantityTons * 1000);
  }
  return 0;
};

const parseScheduleDate = (etaDateTime?: string): Date | null => {
  if (!etaDateTime) return null;
  const dateStr = etaDateTime.includes('T') ? etaDateTime.split('T')[0] : etaDateTime.slice(0, 10);
  const parts = dateStr.split('-');
  if (parts.length !== 3) return null;
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  return Number.isNaN(d.getTime()) ? null : d;
};

const STAGE_LABEL_MAP: Record<string, { label: string; tab: ActiveTab }> = {
  GATE_IN: { label: 'Antrean Timbang Masuk', tab: 'weigh-in' },
  TIMBANG_MASUK: { label: 'Menuju Bongkar Muatan', tab: 'unloading' },
  QC_CHECK: { label: 'Proses Bongkar / Sampling', tab: 'unloading' },
  BONGKAR: { label: 'Menunggu Timbang Keluar', tab: 'weigh-out' },
  TIMBANG_KELUAR: { label: 'Menunggu Gate Out Security', tab: 'security' },
  GATE_OUT: { label: 'Menunggu Checkout Gate Out', tab: 'security' },
};

export function buildAppNotifications({
  purchaseOrders,
  schedules,
  transactions,
  coalOutgoing,
  pendingSheetSync = false,
  safetyConfig,
}: BuildNotificationsInput): AppNotification[] {
  const notifications: AppNotification[] = [];
  const now = new Date();
  const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const DAY_MS = 1000 * 60 * 60 * 24;

  const allCompleted = transactions.filter((t) => t.status === 'COMPLETED');
  const totalIncomingKg = allCompleted.reduce((acc, tx) => acc + getTxNettoKg(tx), 0);
  const totalOutgoingKg = coalOutgoing.reduce((acc, r) => acc + getOutgoingKg(r), 0);
  const stockBalanceTons = (totalIncomingKg - totalOutgoingKg) / 1000;

  const poSummaries = purchaseOrders.map((po) =>
    computePoOperationalSummary(po, schedules, transactions)
  );
  const remainingActivePoTons = Number(
    (
      poSummaries
        .filter((s) => s.isActiveOrOnProgress)
        .reduce((acc, s) => acc + Math.max(0, s.remainingKg), 0) / 1000
    ).toFixed(2)
  );

  // 1. Stock Minimum & Endurance Alerts
  const cfg = safetyConfig || loadStockSafetyConfig();
  const endurance = computeStockEndurance(
    stockBalanceTons,
    coalOutgoing,
    remainingActivePoTons,
    cfg
  );

  if (endurance.statusLevel === 'CRITICAL') {
    notifications.push({
      id: `stock-critical-${Math.round(endurance.currentStockTons)}-${endurance.safetyStockTons}`,
      severity: 'CRITICAL',
      category: 'STOCK',
      title: 'Alert Stok Kritis / Batas Minimum',
      description:
        endurance.alertMessage ||
        `Saldo stok saat ini ${endurance.currentStockTons.toLocaleString('id-ID', { maximumFractionDigits: 2 })} Ton menyentuh batas minimum (${endurance.safetyStockTons.toLocaleString('id-ID')} Ton).`,
      metaLabel: `Stok ${endurance.currentStockTons.toLocaleString('id-ID', { maximumFractionDigits: 1 })} T`,
      targetTab: 'dashboard',
      sortPriority: 100,
    });
  } else if (endurance.statusLevel === 'WARNING') {
    notifications.push({
      id: `stock-warning-${Math.round(endurance.currentStockTons)}-${endurance.safetyStockTons}`,
      severity: 'WARNING',
      category: 'STOCK',
      title: 'Waspada Stok Mendekati Batas Aman',
      description:
        endurance.alertMessage ||
        `Saldo stok ${endurance.currentStockTons.toLocaleString('id-ID', { maximumFractionDigits: 2 })} Ton mendekati batas minimum (${endurance.safetyStockTons.toLocaleString('id-ID')} Ton).`,
      metaLabel:
        endurance.daysOfSupply !== null
          ? `±${endurance.daysOfSupply.toLocaleString('id-ID')} Hr`
          : `Min ${endurance.safetyStockTons.toLocaleString('id-ID')} T`,
      targetTab: 'dashboard',
      sortPriority: 82,
    });
  }

  // 2. Arrival Schedule Alerts (Overdue, Today, Upcoming 3 days)
  const arrivedScheduleIds = new Set<string>();
  transactions.forEach((tx) => {
    if (tx.scheduleId) arrivedScheduleIds.add(tx.scheduleId);
  });

  schedules.forEach((s) => {
    if (s.status !== 'SCHEDULED' && s.status !== 'ON_WAY' && s.status !== 'OVERDUE') return;
    if (arrivedScheduleIds.has(s.id)) return;

    const schDate = parseScheduleDate(s.etaDateTime);
    if (!schDate) return;

    const diffDays = Math.round((todayMid - schDate.getTime()) / DAY_MS);
    const estTons = Number(((s.estimatedTonnage || 0) / 1000).toFixed(1));
    const dateLabel = schDate.toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });

    if (diffDays > 0) {
      notifications.push({
        id: `schedule-overdue-${s.id}-${diffDays}`,
        severity: 'CRITICAL',
        category: 'SCHEDULE',
        title: `Jadwal Terlambat: ${s.supplierName}`,
        description: `PO ${s.poNumber} (ETA ${dateLabel}, est. ${estTons.toLocaleString('id-ID')} Ton) belum tercatat masuk di Pos Security.`,
        metaLabel: `Terlambat ${diffDays} Hr`,
        targetTab: 'schedules',
        sortPriority: 95 + Math.min(diffDays, 4),
      });
    } else if (diffDays === 0) {
      notifications.push({
        id: `schedule-today-${s.id}`,
        severity: 'WARNING',
        category: 'SCHEDULE',
        title: `Jadwal Kedatangan Hari Ini: ${s.supplierName}`,
        description: `PO ${s.poNumber} dijadwalkan tiba hari ini (est. ${estTons.toLocaleString('id-ID')} Ton${s.estimatedTruckCount ? ` · ${s.estimatedTruckCount} rit` : ''}).`,
        metaLabel: 'Hari Ini',
        targetTab: 'schedules',
        sortPriority: 85,
      });
    } else if (diffDays >= -3) {
      const daysAhead = Math.abs(diffDays);
      notifications.push({
        id: `schedule-upcoming-${s.id}`,
        severity: 'INFO',
        category: 'SCHEDULE',
        title: `Jadwal Akan Datang: ${s.supplierName}`,
        description: `PO ${s.poNumber} dijadwalkan masuk ${daysAhead === 1 ? 'besok' : `${daysAhead} hari lagi`} (${dateLabel}, est. ${estTons.toLocaleString('id-ID')} Ton).`,
        metaLabel: daysAhead === 1 ? 'Besok' : `H+${daysAhead}`,
        targetTab: 'schedules',
        sortPriority: 55 - daysAhead,
      });
    }
  });

  // 3. Active Trucks Currently Inside Terminal
  const activeTrucks = transactions
    .filter((t) => t.status !== 'COMPLETED' && t.status !== 'REJECTED')
    .sort(
      (a, b) =>
        new Date(b.gateInTime || b.createdAt || 0).getTime() -
        new Date(a.gateInTime || a.createdAt || 0).getTime()
    );

  activeTrucks.forEach((tx) => {
    const stageInfo = STAGE_LABEL_MAP[tx.status] || {
      label: tx.status,
      tab: 'security' as ActiveTab,
    };
    const gateInDate = tx.gateInTime ? new Date(tx.gateInTime) : null;
    const timeStr =
      gateInDate && !Number.isNaN(gateInDate.getTime())
        ? gateInDate.toLocaleTimeString('id-ID', {
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          }) + ' WIB'
        : '';

    notifications.push({
      id: `active-tx-${tx.id}-${tx.status}`,
      severity: 'INFO',
      category: 'OPERATIONS',
      title: `Armada Aktif: ${tx.vehiclePlate} (${tx.supplierName})`,
      description: `PO ${tx.poNumber} sedang di tahap ${stageInfo.label}${timeStr ? ` · Masuk ${timeStr}` : ''}.`,
      metaLabel: stageInfo.label.split(' ')[0],
      targetTab: stageInfo.tab,
      targetFilterId: tx.id,
      sortPriority: 68,
    });
  });

  // 4. Active PO Near Completion or Over Tolerance
  poSummaries.forEach((summary) => {
    const targetKg = Number(summary.po.targetTonnage || 0);
    if (targetKg <= 0) return;
    const tolPct = Number(summary.po.tolerancePercentage) > 0 ? Number(summary.po.tolerancePercentage) : 5;
    const realizedPct = summary.progressPct;

    if (realizedPct > 100 + tolPct) {
      notifications.push({
        id: `po-over-${summary.po.id}-${Math.round(realizedPct)}`,
        severity: 'CRITICAL',
        category: 'PO',
        title: `Kuota PO Melebihi Toleransi: ${summary.po.poNumber}`,
        description: `${summary.po.supplierName} mencapai ${realizedPct.toFixed(1)}% dari target PO (batas toleransi +${tolPct}%).`,
        metaLabel: `${realizedPct.toFixed(1)}%`,
        targetTab: 'po',
        sortPriority: 88,
      });
    } else if (summary.isActivePo && realizedPct >= 90 && realizedPct < 100) {
      notifications.push({
        id: `po-near-full-${summary.po.id}-${Math.floor(realizedPct)}`,
        severity: 'WARNING',
        category: 'PO',
        title: `Kuota PO Hampir Terpenuhi: ${summary.po.poNumber}`,
        description: `${summary.po.supplierName} sudah terealisasi ${realizedPct.toFixed(1)}% · Sisa ${(summary.remainingKg / 1000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} Ton.`,
        metaLabel: `${realizedPct.toFixed(0)}%`,
        targetTab: 'po',
        sortPriority: 72,
      });
    }
  });

  // 5. Pending QC-PA Lab Input (disinkronkan dengan badge Sidebar & menu QC-PA)
  const pendingQcList = transactions.filter(
    (t) =>
      (Boolean(t.weighOutTime) || t.status === 'GATE_OUT' || t.status === 'COMPLETED') &&
      !t.qcTime
  );

  if (pendingQcList.length > 0) {
    const over24hCount = pendingQcList.filter((t) => {
      const refTime = new Date(t.weighOutTime || t.gateOutTime || t.gateInTime || 0).getTime();
      return refTime > 0 && now.getTime() - refTime >= DAY_MS;
    }).length;

    notifications.push({
      id: `qc-pending-${pendingQcList.length}`,
      severity: 'WARNING',
      category: 'QC',
      title: `${pendingQcList.length} Ritase Menunggu Hasil Lab QC-PA`,
      description:
        over24hCount > 0 && over24hCount < pendingQcList.length
          ? `Terdapat ${pendingQcList.length} ritase pasca timbang keluar yang belum dilengkapi hasil uji lab QC-PA (${over24hCount} di antaranya ≥24 jam).`
          : `Terdapat ${pendingQcList.length} ritase pasca timbang keluar yang belum dilengkapi hasil uji lab QC-PA.`,
      metaLabel: `${pendingQcList.length} Pending`,
      targetTab: 'qc',
      sortPriority: 64,
    });
  }

  // 6. Pending Google Sheets Sync
  if (pendingSheetSync) {
    notifications.push({
      id: 'sync-pending-sheets',
      severity: 'INFO',
      category: 'SYNC',
      title: 'Perubahan Belum Disinkronkan ke Google Sheet',
      description: 'Ada perubahan data operasional lokal yang siap disinkronkan ke Google Spreadsheet.',
      metaLabel: 'Sync',
      targetTab: 'googlesheet',
      sortPriority: 50,
    });
  }

  return notifications.sort((a, b) => b.sortPriority - a.sortPriority);
}
