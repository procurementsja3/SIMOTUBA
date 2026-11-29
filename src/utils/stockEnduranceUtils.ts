import { CoalOutgoingRecord } from '../types/coal';

export type UsageWindowMode = 'ALL' | '7D' | '30D';
export type StockEnduranceLevel = 'SAFE' | 'WARNING' | 'CRITICAL' | 'NO_USAGE';

export interface StockSafetyConfig {
  safetyStockTons: number;
  warningDaysThreshold: number;
  criticalDaysThreshold: number;
  manualDailyUsageTons: number;
  usageWindow: UsageWindowMode;
}

export const DEFAULT_STOCK_SAFETY_CONFIG: StockSafetyConfig = {
  safetyStockTons: 200,
  warningDaysThreshold: 7,
  criticalDaysThreshold: 3,
  manualDailyUsageTons: 0,
  usageWindow: 'ALL',
};

const STORAGE_KEY = 'simotuba_stock_safety_config_v1';

export function loadStockSafetyConfig(): StockSafetyConfig {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STOCK_SAFETY_CONFIG };
    const parsed = JSON.parse(raw) as Partial<StockSafetyConfig>;
    return {
      safetyStockTons:
        typeof parsed.safetyStockTons === 'number' && Number.isFinite(parsed.safetyStockTons) && parsed.safetyStockTons >= 0
          ? parsed.safetyStockTons
          : DEFAULT_STOCK_SAFETY_CONFIG.safetyStockTons,
      warningDaysThreshold:
        typeof parsed.warningDaysThreshold === 'number' && Number.isFinite(parsed.warningDaysThreshold) && parsed.warningDaysThreshold >= 1
          ? parsed.warningDaysThreshold
          : DEFAULT_STOCK_SAFETY_CONFIG.warningDaysThreshold,
      criticalDaysThreshold:
        typeof parsed.criticalDaysThreshold === 'number' && Number.isFinite(parsed.criticalDaysThreshold) && parsed.criticalDaysThreshold >= 0
          ? parsed.criticalDaysThreshold
          : DEFAULT_STOCK_SAFETY_CONFIG.criticalDaysThreshold,
      manualDailyUsageTons:
        typeof parsed.manualDailyUsageTons === 'number' && Number.isFinite(parsed.manualDailyUsageTons) && parsed.manualDailyUsageTons >= 0
          ? parsed.manualDailyUsageTons
          : DEFAULT_STOCK_SAFETY_CONFIG.manualDailyUsageTons,
      usageWindow:
        parsed.usageWindow === '7D' || parsed.usageWindow === '30D' || parsed.usageWindow === 'ALL'
          ? parsed.usageWindow
          : DEFAULT_STOCK_SAFETY_CONFIG.usageWindow,
    };
  } catch {
    return { ...DEFAULT_STOCK_SAFETY_CONFIG };
  }
}

export function saveStockSafetyConfig(config: StockSafetyConfig): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export interface StockEnduranceMetrics {
  currentStockTons: number;
  avgDailyUsageTons: number;
  usageSource: 'ACTUAL' | 'MANUAL' | 'NONE';
  activeUsageDaysCount: number;
  windowFallbackUsed: boolean;
  daysOfSupply: number | null;
  projectedDaysWithActivePo: number | null;
  estimatedDepletionDateLabel: string | null;
  safetyStockTons: number;
  diffFromSafetyTons: number;
  stockRatioPct: number;
  safetyMarkerPct: number;
  remainingActivePoTons: number;
  statusLevel: StockEnduranceLevel;
  statusLabel: string;
  alertMessage: string | null;
}

const getRecordKg = (r: CoalOutgoingRecord): number => {
  if (typeof r.quantityKg === 'number' && Number.isFinite(r.quantityKg) && r.quantityKg > 0) {
    return r.quantityKg;
  }
  if (typeof r.quantityTons === 'number' && Number.isFinite(r.quantityTons) && r.quantityTons > 0) {
    return Math.round(r.quantityTons * 1000);
  }
  return 0;
};

const parseLocalYmd = (ymd: string): Date | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((ymd || '').trim());
  if (!match) return null;
  const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(d.getTime()) ? null : d;
};

export function computeStockEndurance(
  estimatedStockBalanceTons: number,
  coalOutgoing: CoalOutgoingRecord[],
  remainingActivePoTons: number,
  config: StockSafetyConfig
): StockEnduranceMetrics {
  const currentStockTons = Number(estimatedStockBalanceTons.toFixed(2));
  const safeCurrentStockTons = Math.max(0, currentStockTons);
  const safetyStockTons = Math.max(0, config.safetyStockTons);
  const criticalDays = Math.max(0, Math.min(config.criticalDaysThreshold, config.warningDaysThreshold));
  const warningDays = Math.max(criticalDays + 1, config.warningDaysThreshold);

  // Aggregate outgoing kg per calendar date
  const allDailyTotalsKg = new Map<string, number>();
  coalOutgoing.forEach((rec) => {
    const kg = getRecordKg(rec);
    if (kg <= 0 || !rec.date) return;
    const key = rec.date.trim();
    allDailyTotalsKg.set(key, (allDailyTotalsKg.get(key) || 0) + kg);
  });

  const now = new Date();
  now.setHours(0, 0, 0, 0);

  let scopedDailyMap = allDailyTotalsKg;
  let windowFallbackUsed = false;

  if (config.usageWindow !== 'ALL' && allDailyTotalsKg.size > 0) {
    const windowDays = config.usageWindow === '7D' ? 7 : 30;
    const cutoff = new Date(now);
    cutoff.setDate(cutoff.getDate() - (windowDays - 1));

    const filtered = new Map<string, number>();
    allDailyTotalsKg.forEach((kg, dateKey) => {
      const parsed = parseLocalYmd(dateKey);
      if (parsed && parsed >= cutoff) {
        filtered.set(dateKey, kg);
      }
    });

    if (filtered.size > 0) {
      scopedDailyMap = filtered;
    } else {
      windowFallbackUsed = true;
    }
  }

  const activeUsageDaysCount = scopedDailyMap.size;
  const scopedTotalKg = Array.from(scopedDailyMap.values()).reduce((acc, v) => acc + v, 0);
  const actualAvgDailyTons =
    activeUsageDaysCount > 0 ? Number((scopedTotalKg / 1000 / activeUsageDaysCount).toFixed(2)) : 0;

  let avgDailyUsageTons = 0;
  let usageSource: 'ACTUAL' | 'MANUAL' | 'NONE' = 'NONE';

  if (config.manualDailyUsageTons > 0) {
    avgDailyUsageTons = Number(config.manualDailyUsageTons.toFixed(2));
    usageSource = 'MANUAL';
  } else if (actualAvgDailyTons > 0) {
    avgDailyUsageTons = actualAvgDailyTons;
    usageSource = 'ACTUAL';
  }

  const daysOfSupply =
    avgDailyUsageTons > 0
      ? Number((safeCurrentStockTons / avgDailyUsageTons).toFixed(1))
      : null;

  const safeRemainingPoTons = Math.max(0, Number(remainingActivePoTons.toFixed(2)));
  const projectedDaysWithActivePo =
    avgDailyUsageTons > 0
      ? Number(((safeCurrentStockTons + safeRemainingPoTons) / avgDailyUsageTons).toFixed(1))
      : null;

  let estimatedDepletionDateLabel: string | null = null;
  if (daysOfSupply !== null) {
    const depletionDate = new Date(now);
    depletionDate.setDate(depletionDate.getDate() + Math.floor(daysOfSupply));
    estimatedDepletionDateLabel = depletionDate.toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }

  const diffFromSafetyTons = Number((currentStockTons - safetyStockTons).toFixed(2));

  // Scale gauge: max reference is max(safetyStockTons * 2.5, currentStockTons * 1.15, 100)
  const gaugeMax = Math.max(safetyStockTons * 2.5, safeCurrentStockTons * 1.15, 100);
  const stockRatioPct = Math.min(100, Math.max(0, (safeCurrentStockTons / gaugeMax) * 100));
  const safetyMarkerPct =
    safetyStockTons > 0 ? Math.min(96, Math.max(4, (safetyStockTons / gaugeMax) * 100)) : 0;

  let statusLevel: StockEnduranceLevel = 'SAFE';
  let statusLabel = 'STOK AMAN';
  let alertMessage: string | null = null;

  const isStockCritical = currentStockTons <= 0 || (safetyStockTons > 0 && currentStockTons <= safetyStockTons);
  const isDaysCritical = daysOfSupply !== null && daysOfSupply <= criticalDays;
  const isStockWarning =
    safetyStockTons > 0 && currentStockTons > safetyStockTons && currentStockTons <= safetyStockTons * 1.5;
  const isDaysWarning =
    daysOfSupply !== null && daysOfSupply > criticalDays && daysOfSupply <= warningDays;

  if (isStockCritical || isDaysCritical) {
    statusLevel = 'CRITICAL';
    statusLabel = 'KRITIS · SEGERA ORDER';
    if (isStockCritical && isDaysCritical) {
      alertMessage = `Saldo stok (${currentStockTons.toLocaleString('id-ID', { maximumFractionDigits: 2 })} Ton) berada di bawah/setara batas minimum (${safetyStockTons.toLocaleString('id-ID')} Ton) dan hanya bertahan ±${daysOfSupply?.toLocaleString('id-ID')} hari. Segera terbitkan PO baru atau percepat jadwal kirim.`;
    } else if (isStockCritical) {
      alertMessage = `Saldo stok (${currentStockTons.toLocaleString('id-ID', { maximumFractionDigits: 2 })} Ton) telah menyentuh batas stok minimum (${safetyStockTons.toLocaleString('id-ID')} Ton). Segera lakukan pengisian stockpile.`;
    } else {
      alertMessage = `Estimasi ketahanan stok tinggal ±${daysOfSupply?.toLocaleString('id-ID')} hari (≤ ${criticalDays} hari batas kritis). Segera percepat kedatangan armada atau buka PO baru.`;
    }
  } else if (isStockWarning || isDaysWarning) {
    statusLevel = 'WARNING';
    statusLabel = 'WASPADA · REORDER POINT';
    if (isDaysWarning) {
      alertMessage = `Estimasi ketahanan stok tersisa ±${daysOfSupply?.toLocaleString('id-ID')} hari (≤ ${warningDays} hari ambang waspada). Disarankan menyiapkan PO baru atau memastikan jadwal kirim aktif berjalan lancar.`;
    } else {
      alertMessage = `Saldo stok (${currentStockTons.toLocaleString('id-ID', { maximumFractionDigits: 2 })} Ton) mendekati batas minimum (${safetyStockTons.toLocaleString('id-ID')} Ton). Pantau jadwal pengiriman aktif dan siapkan rencana PO berikutnya.`;
    }
  } else if (daysOfSupply === null) {
    statusLevel = 'NO_USAGE';
    statusLabel = 'MENUNGGU DATA PEMAKAIAN';
    alertMessage = null;
  }

  return {
    currentStockTons,
    avgDailyUsageTons,
    usageSource,
    activeUsageDaysCount,
    windowFallbackUsed,
    daysOfSupply,
    projectedDaysWithActivePo,
    estimatedDepletionDateLabel,
    safetyStockTons,
    diffFromSafetyTons,
    stockRatioPct,
    safetyMarkerPct,
    remainingActivePoTons: safeRemainingPoTons,
    statusLevel,
    statusLabel,
    alertMessage,
  };
}
