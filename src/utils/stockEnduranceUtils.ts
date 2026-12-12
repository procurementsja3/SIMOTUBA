import { CoalOutgoingRecord } from '../types/coal';

export type UsageWindowMode = 'ALL' | '7D' | '30D';
export type StockChartPeriodMode = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
export type DailyBreakdownRange = '7D' | '14D' | '30D';
export type MonthlyBreakdownRange = 'ALL' | '1M' | '3M' | '6M';
export type YearlyChartSelection = 'LATEST' | 'ALL_YEARS' | number;
export type StockEnduranceLevel = 'SAFE' | 'WARNING' | 'CRITICAL' | 'NO_USAGE';

export interface StockSafetyConfig {
  safetyStockTons: number;
  warningDaysThreshold: number;
  criticalDaysThreshold: number;
  manualDailyUsageTons: number;
  usageWindow: UsageWindowMode;
}

export const STANDARD_DAILY_USAGE_TONS = 31; // ±31.000 Kg/hari kebutuhan operasional standar

export const DEFAULT_STOCK_SAFETY_CONFIG: StockSafetyConfig = {
  safetyStockTons: 200,
  warningDaysThreshold: 7,
  criticalDaysThreshold: 3,
  manualDailyUsageTons: 0,
  usageWindow: 'ALL',
};

const STORAGE_KEY = 'simotuba_stock_safety_config_v1';

export const STOCK_SAFETY_CONFIG_UPDATED_EVENT = 'simotuba_stock_safety_config_updated';
export const STOCK_SAFETY_CONFIG_LOCAL_SAVE_EVENT = 'simotuba_stock_safety_config_local_save';

export function sanitizeStockSafetyConfig(parsed: Partial<StockSafetyConfig> | null | undefined): StockSafetyConfig {
  const safeParsed = parsed || {};
  return {
    safetyStockTons:
      typeof safeParsed.safetyStockTons === 'number' && Number.isFinite(safeParsed.safetyStockTons) && safeParsed.safetyStockTons >= 0
        ? safeParsed.safetyStockTons
        : DEFAULT_STOCK_SAFETY_CONFIG.safetyStockTons,
    warningDaysThreshold:
      typeof safeParsed.warningDaysThreshold === 'number' && Number.isFinite(safeParsed.warningDaysThreshold) && safeParsed.warningDaysThreshold >= 1
        ? safeParsed.warningDaysThreshold
        : DEFAULT_STOCK_SAFETY_CONFIG.warningDaysThreshold,
    criticalDaysThreshold:
      typeof safeParsed.criticalDaysThreshold === 'number' && Number.isFinite(safeParsed.criticalDaysThreshold) && safeParsed.criticalDaysThreshold >= 0
        ? safeParsed.criticalDaysThreshold
        : DEFAULT_STOCK_SAFETY_CONFIG.criticalDaysThreshold,
    manualDailyUsageTons:
      typeof safeParsed.manualDailyUsageTons === 'number' && Number.isFinite(safeParsed.manualDailyUsageTons) && safeParsed.manualDailyUsageTons >= 0
        ? safeParsed.manualDailyUsageTons
        : DEFAULT_STOCK_SAFETY_CONFIG.manualDailyUsageTons,
    usageWindow:
      safeParsed.usageWindow === '7D' || safeParsed.usageWindow === '30D' || safeParsed.usageWindow === 'ALL'
        ? safeParsed.usageWindow
        : DEFAULT_STOCK_SAFETY_CONFIG.usageWindow,
  };
}

export function loadStockSafetyConfig(): StockSafetyConfig {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STOCK_SAFETY_CONFIG };
    const parsed = JSON.parse(raw) as Partial<StockSafetyConfig>;
    return sanitizeStockSafetyConfig(parsed);
  } catch {
    return { ...DEFAULT_STOCK_SAFETY_CONFIG };
  }
}

export function saveStockSafetyConfig(
  config: StockSafetyConfig,
  options?: { fromCloud?: boolean }
): void {
  try {
    const sanitized = sanitizeStockSafetyConfig(config);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitized));
    window.dispatchEvent(new Event(STOCK_SAFETY_CONFIG_UPDATED_EVENT));
    if (!options?.fromCloud) {
      window.dispatchEvent(
        new CustomEvent<StockSafetyConfig>(STOCK_SAFETY_CONFIG_LOCAL_SAVE_EVENT, {
          detail: sanitized,
        })
      );
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export interface StockEnduranceMetrics {
  currentStockTons: number;
  avgDailyUsageTons: number;
  usageSource: 'ACTUAL' | 'MANUAL' | 'STANDARD' | 'NONE';
  activeUsageDaysCount: number;
  excludedReconciliationCount: number;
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

const isStockReconciliationRecord = (r: CoalOutgoingRecord): boolean => {
  if (r.isStockReconciliation) return true;
  if (typeof r.targetStockBalanceKg === 'number' && Number.isFinite(r.targetStockBalanceKg)) {
    return true;
  }
  const notes = (r.notes || '').trim();
  if (/(?:penyesuaian\s+saldo|samakan\s+saldo|stock\s*opname)/i.test(notes)) {
    return true;
  }
  return false;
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

  // Aggregate genuine operational outgoing kg per calendar date
  // (Kecualikan catatan Penyesuaian Saldo / Stock Opname agar tidak mendistorsi rata-rata pemakaian harian)
  const allDailyTotalsKg = new Map<string, number>();
  let excludedReconciliationCount = 0;

  coalOutgoing.forEach((rec) => {
    const kg = getRecordKg(rec);
    if (kg <= 0 || !rec.date) return;

    if (isStockReconciliationRecord(rec)) {
      excludedReconciliationCount += 1;
      return;
    }

    // Jika 1 baris rekap periode operasional (bukan penyesuaian saldo), sebar rata per hari agar Ton/Hr akurat
    if (rec.periodStartDate && rec.periodEndDate && rec.periodStartDate !== rec.periodEndDate) {
      const start = parseLocalYmd(rec.periodStartDate);
      const end = parseLocalYmd(rec.periodEndDate);
      if (start && end && end >= start) {
        const spanDays = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
        if (spanDays > 1 && spanDays <= 366) {
          const perDayKg = kg / spanDays;
          const cursor = new Date(start);
          for (let i = 0; i < spanDays; i++) {
            const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`;
            allDailyTotalsKg.set(key, (allDailyTotalsKg.get(key) || 0) + perDayKg);
            cursor.setDate(cursor.getDate() + 1);
          }
          return;
        }
      }
    }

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
  let usageSource: 'ACTUAL' | 'MANUAL' | 'STANDARD' | 'NONE' = 'NONE';

  if (config.manualDailyUsageTons > 0) {
    avgDailyUsageTons = Number(config.manualDailyUsageTons.toFixed(2));
    usageSource = 'MANUAL';
  } else if (actualAvgDailyTons > 0) {
    avgDailyUsageTons = actualAvgDailyTons;
    usageSource = 'ACTUAL';
  } else if (safeCurrentStockTons > 0) {
    // Jika belum ada pengeluaran operasional harian murni (misal baru penyesuaian saldo akhir),
    // gunakan acuan kebutuhan operasional standar ±31 Ton/hari (31.000 Kg/hari) agar estimasi bertahan akurat
    avgDailyUsageTons = STANDARD_DAILY_USAGE_TONS;
    usageSource = 'STANDARD';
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
    excludedReconciliationCount,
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

export interface StockVsUsagePoint {
  dateKey: string;
  shortLabel: string;
  fullLabel: string;
  openingStockTons: number;
  incomingTons: number;
  usageTons: number;
  adjustmentTons?: number;
  stockBalanceTons: number;
  isBelowSafety: boolean;
  hasHistoricalOpeningGap?: boolean;
}

export interface StockVsUsageSeriesResult {
  points: StockVsUsagePoint[];
  windowFallbackUsed: boolean;
  totalUsageInSeriesTons: number;
  totalIncomingInSeriesTons: number;
  availableYears: number[];
  resolvedYear: number | null;
}

const formatLocalYmd = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const extractDateKey = (value?: string): string | null => {
  if (!value) return null;
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return formatLocalYmd(parsed);
};

const getTxNettoKg = (tx: {
  nettoWeight?: number;
  nettoTons?: number;
  grossWeight?: number;
  tareWeight?: number;
}): number => {
  if (typeof tx.nettoWeight === 'number' && Number.isFinite(tx.nettoWeight) && tx.nettoWeight > 0) {
    return tx.nettoWeight;
  }
  if (typeof tx.nettoTons === 'number' && Number.isFinite(tx.nettoTons) && tx.nettoTons > 0) {
    return Math.round(tx.nettoTons * 1000);
  }
  if (
    typeof tx.grossWeight === 'number' &&
    typeof tx.tareWeight === 'number' &&
    tx.grossWeight > tx.tareWeight
  ) {
    return tx.grossWeight - tx.tareWeight;
  }
  return 0;
};

const getIsoWeekRange = (d: Date) => {
  const target = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dayNum = (target.getDay() + 6) % 7; // Monday = 0, Sunday = 6
  const monday = new Date(target);
  monday.setDate(target.getDate() - dayNum);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);

  const thursday = new Date(monday);
  thursday.setDate(monday.getDate() + 3);
  const isoYear = thursday.getFullYear();
  const firstThursday = new Date(isoYear, 0, 4);
  const firstDayNum = (firstThursday.getDay() + 6) % 7;
  const firstMonday = new Date(firstThursday);
  firstMonday.setDate(firstThursday.getDate() - firstDayNum);
  const isoWeek =
    1 + Math.round((monday.getTime() - firstMonday.getTime()) / (7 * 24 * 60 * 60 * 1000));

  return {
    weekKey: `${isoYear}-W${String(isoWeek).padStart(2, '0')}`,
    isoYear,
    isoWeek,
    start: monday,
    end: sunday,
  };
};

const formatDdMm = (d: Date): string =>
  `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;

export function buildStockVsUsageSeries(
  completedTransactions: Array<{
    weighOutTime?: string;
    gateOutTime?: string;
    gateInTime?: string;
    suratJalanDate?: string;
    nettoWeight?: number;
    nettoTons?: number;
    grossWeight?: number;
    tareWeight?: number;
  }>,
  coalOutgoing: CoalOutgoingRecord[],
  windowMode: UsageWindowMode,
  safetyStockTons: number,
  periodMode: StockChartPeriodMode = 'DAILY',
  monthlyRange: MonthlyBreakdownRange = 'ALL',
  yearlySelection: YearlyChartSelection = 'LATEST',
  dailyRange: DailyBreakdownRange = '14D'
): StockVsUsageSeriesResult {
  const incomingByDateKg = new Map<string, number>();
  const usageByDateKg = new Map<string, number>();
  const rawReconciliationByDateKg = new Map<string, number>();

  completedTransactions.forEach((tx) => {
    const kg = getTxNettoKg(tx);
    if (kg <= 0) return;
    const key =
      extractDateKey(tx.weighOutTime) ||
      extractDateKey(tx.gateOutTime) ||
      extractDateKey(tx.gateInTime) ||
      extractDateKey(tx.suratJalanDate);
    if (!key) return;
    incomingByDateKg.set(key, (incomingByDateKg.get(key) || 0) + kg);
  });

  const addDistributedRecordKg = (targetMap: Map<string, number>, rec: CoalOutgoingRecord, kg: number) => {
    if (rec.periodStartDate && rec.periodEndDate && rec.periodStartDate !== rec.periodEndDate) {
      const start = parseLocalYmd(rec.periodStartDate);
      const end = parseLocalYmd(rec.periodEndDate);
      if (start && end && end >= start) {
        const spanDays = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
        if (spanDays > 1 && spanDays <= 366) {
          const perDayKg = kg / spanDays;
          const cursor = new Date(start);
          for (let i = 0; i < spanDays; i++) {
            const dKey = formatLocalYmd(cursor);
            targetMap.set(dKey, (targetMap.get(dKey) || 0) + perDayKg);
            cursor.setDate(cursor.getDate() + 1);
          }
          return;
        }
      }
    }
    const key = extractDateKey(rec.date);
    if (!key) return;
    targetMap.set(key, (targetMap.get(key) || 0) + kg);
  };

  coalOutgoing.forEach((rec) => {
    const kg = getRecordKg(rec);
    if (kg <= 0) return;
    if (isStockReconciliationRecord(rec)) {
      addDistributedRecordKg(rawReconciliationByDateKg, rec, kg);
    } else {
      addDistributedRecordKg(usageByDateKg, rec, kg);
    }
  });

  const genuineDateKeys = Array.from(
    new Set<string>([...incomingByDateKg.keys(), ...usageByDateKg.keys()])
  ).sort();
  const firstGenuineDateKey = genuineDateKeys.length > 0 ? genuineDateKeys[0] : null;

  // Penyesuaian saldo (Stock Opname / Samakan Saldo) yang tercatat sebelum tanggal penerimaan/pemakaian pertama
  // digabungkan ke akhir rentang penyesuaian agar tidak memicu minggu/bulan kosong bernilai 0 sebelum stok masuk.
  const adjustmentByDateKg = new Map<string, number>();
  if (rawReconciliationByDateKg.size > 0) {
    if (firstGenuineDateKey) {
      const reconKeysOnOrAfterStart = Array.from(rawReconciliationByDateKg.keys())
        .filter((k) => k >= firstGenuineDateKey)
        .sort();
      const anchorKey =
        reconKeysOnOrAfterStart.length > 0
          ? reconKeysOnOrAfterStart[reconKeysOnOrAfterStart.length - 1]
          : firstGenuineDateKey;

      rawReconciliationByDateKg.forEach((kg, dKey) => {
        const targetKey = dKey < firstGenuineDateKey ? anchorKey : dKey;
        adjustmentByDateKg.set(targetKey, (adjustmentByDateKg.get(targetKey) || 0) + kg);
      });
    } else {
      rawReconciliationByDateKg.forEach((kg, dKey) => {
        adjustmentByDateKg.set(dKey, (adjustmentByDateKg.get(dKey) || 0) + kg);
      });
    }
  }

  const allDateKeys = Array.from(
    new Set<string>([
      ...incomingByDateKg.keys(),
      ...usageByDateKg.keys(),
      ...adjustmentByDateKg.keys(),
    ])
  ).sort();

  if (allDateKeys.length === 0) {
    return {
      points: [],
      windowFallbackUsed: false,
      totalUsageInSeriesTons: 0,
      totalIncomingInSeriesTons: 0,
      availableYears: [],
      resolvedYear: null,
    };
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayKey = formatLocalYmd(today);

  const firstKey = allDateKeys[0];
  const lastDataKey = allDateKeys[allDateKeys.length - 1];
  const latestKey = lastDataKey < todayKey ? todayKey : lastDataKey;

  const firstDate = parseLocalYmd(firstKey)!;
  const latestDate = parseLocalYmd(latestKey)!;

  const availableYears = Array.from(
    new Set<number>(
      allDateKeys
        .map((k) => Number(k.slice(0, 4)))
        .filter((y) => Number.isFinite(y) && y > 1900)
    )
  ).sort((a, b) => b - a);

  // Build continuous daily timeline if span <= 62 days, otherwise use active event dates + latestKey
  const spanDays = Math.round((latestDate.getTime() - firstDate.getTime()) / (1000 * 60 * 60 * 24));
  let fullTimelineKeys: string[] = [];

  if (spanDays <= 62) {
    const cursor = new Date(firstDate);
    while (cursor <= latestDate) {
      fullTimelineKeys.push(formatLocalYmd(cursor));
      cursor.setDate(cursor.getDate() + 1);
    }
  } else {
    fullTimelineKeys = [...allDateKeys];
    if (fullTimelineKeys[fullTimelineKeys.length - 1] !== latestKey) {
      fullTimelineKeys.push(latestKey);
    }
  }

  // Build continuous daily timeline if span <= 62 days, otherwise use active event dates + latestKey

  // Compute exact cumulative stock balance across the full timeline
  let runningBalanceKg = 0;
  const dailyRecords = fullTimelineKeys.map((dateKey) => {
    const openingBalanceKg = runningBalanceKg;
    const inKg = incomingByDateKg.get(dateKey) || 0;
    const outKg = usageByDateKg.get(dateKey) || 0;
    const adjKg = adjustmentByDateKg.get(dateKey) || 0;
    runningBalanceKg += inKg - outKg - adjKg;

    const d = parseLocalYmd(dateKey);
    const shortLabel = d
      ? d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' })
      : dateKey;
    const fullLabel = d
      ? d.toLocaleDateString('id-ID', {
          weekday: 'short',
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        })
      : dateKey;

    const toNonNegativeStockTons = (kg: number): number =>
      Math.max(0, Number((kg / 1000).toFixed(2)));
    const openingStockTons = toNonNegativeStockTons(openingBalanceKg);
    const stockBalanceTons = toNonNegativeStockTons(runningBalanceKg);
    return {
      dateKey,
      date: d,
      inKg,
      outKg,
      adjKg,
      openingBalanceKg,
      closingBalanceKg: runningBalanceKg,
      point: {
        dateKey,
        shortLabel,
        fullLabel,
        openingStockTons,
        incomingTons: Number((inKg / 1000).toFixed(2)),
        usageTons: Number((outKg / 1000).toFixed(2)),
        adjustmentTons: Number((adjKg / 1000).toFixed(2)),
        stockBalanceTons,
        isBelowSafety:
          stockBalanceTons <= 0 || (safetyStockTons > 0 && stockBalanceTons <= safetyStockTons),
        hasHistoricalOpeningGap: runningBalanceKg < 0,
      } as StockVsUsagePoint,
    };
  });

  // Breakdown khusus periode Harian: 7 Hari, 14 Hari, atau 30 Hari terakhir per tanggal kalender
  if (periodMode === 'DAILY') {
    const daysCount = dailyRange === '7D' ? 7 : dailyRange === '30D' ? 30 : 14;
    const startDateDaily = new Date(latestDate);
    startDateDaily.setDate(startDateDaily.getDate() - (daysCount - 1));
    const startKeyDaily = formatLocalYmd(startDateDaily);

    let runningKg = 0;
    allDateKeys.forEach((dateKey) => {
      if (dateKey < startKeyDaily) {
        runningKg +=
          (incomingByDateKg.get(dateKey) || 0) -
          (usageByDateKg.get(dateKey) || 0) -
          (adjustmentByDateKg.get(dateKey) || 0);
      }
    });

    const dailyPoints: StockVsUsagePoint[] = [];
    const cursor = new Date(startDateDaily);
    while (cursor <= latestDate) {
      const key = formatLocalYmd(cursor);
      const openingKg = runningKg;
      const inKg = incomingByDateKg.get(key) || 0;
      const outKg = usageByDateKg.get(key) || 0;
      const adjKg = adjustmentByDateKg.get(key) || 0;
      runningKg += inKg - outKg - adjKg;
      const openingStockTons = Math.max(0, Number((openingKg / 1000).toFixed(2)));
      const stockBalanceTons = Math.max(0, Number((runningKg / 1000).toFixed(2)));
      dailyPoints.push({
        dateKey: key,
        shortLabel: cursor.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' }),
        fullLabel: cursor.toLocaleDateString('id-ID', {
          weekday: 'short',
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        }),
        openingStockTons,
        incomingTons: Number((inKg / 1000).toFixed(2)),
        usageTons: Number((outKg / 1000).toFixed(2)),
        adjustmentTons: Number((adjKg / 1000).toFixed(2)),
        stockBalanceTons,
        isBelowSafety:
          stockBalanceTons <= 0 || (safetyStockTons > 0 && stockBalanceTons <= safetyStockTons),
        hasHistoricalOpeningGap: runningKg < 0,
      });
      cursor.setDate(cursor.getDate() + 1);
    }

    return {
      points: dailyPoints,
      windowFallbackUsed: false,
      totalUsageInSeriesTons: Number(
        dailyPoints.reduce((acc, p) => acc + p.usageTons, 0).toFixed(2)
      ),
      totalIncomingInSeriesTons: Number(
        dailyPoints.reduce((acc, p) => acc + p.incomingTons, 0).toFixed(2)
      ),
      availableYears,
      resolvedYear: null,
    };
  }

  // Breakdown khusus periode Bulanan: 1 Bulan (harian), 3 Bulan, 6 Bulan, atau Semua Bulan
  if (periodMode === 'MONTHLY' && monthlyRange !== 'ALL') {
    if (monthlyRange === '1M') {
      const startDate1M = new Date(
        latestDate.getFullYear(),
        latestDate.getMonth() - 1,
        latestDate.getDate()
      );
      const startKey1M = formatLocalYmd(startDate1M);

      let runningKg = 0;
      allDateKeys.forEach((dateKey) => {
        if (dateKey < startKey1M) {
          runningKg +=
            (incomingByDateKg.get(dateKey) || 0) -
            (usageByDateKg.get(dateKey) || 0) -
            (adjustmentByDateKg.get(dateKey) || 0);
        }
      });

      const points1M: StockVsUsagePoint[] = [];
      const cursor = new Date(startDate1M);
      while (cursor <= latestDate) {
        const key = formatLocalYmd(cursor);
        const openingKg = runningKg;
        const inKg = incomingByDateKg.get(key) || 0;
        const outKg = usageByDateKg.get(key) || 0;
        const adjKg = adjustmentByDateKg.get(key) || 0;
        runningKg += inKg - outKg - adjKg;
        const openingStockTons = Math.max(0, Number((openingKg / 1000).toFixed(2)));
        const stockBalanceTons = Math.max(0, Number((runningKg / 1000).toFixed(2)));
        points1M.push({
          dateKey: key,
          shortLabel: cursor.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' }),
          fullLabel: cursor.toLocaleDateString('id-ID', {
            weekday: 'short',
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          }),
          openingStockTons,
          incomingTons: Number((inKg / 1000).toFixed(2)),
          usageTons: Number((outKg / 1000).toFixed(2)),
          adjustmentTons: Number((adjKg / 1000).toFixed(2)),
          stockBalanceTons,
          isBelowSafety:
            stockBalanceTons <= 0 || (safetyStockTons > 0 && stockBalanceTons <= safetyStockTons),
          hasHistoricalOpeningGap: runningKg < 0,
        });
        cursor.setDate(cursor.getDate() + 1);
      }

      return {
        points: points1M,
        windowFallbackUsed: false,
        totalUsageInSeriesTons: Number(
          points1M.reduce((acc, p) => acc + p.usageTons, 0).toFixed(2)
        ),
        totalIncomingInSeriesTons: Number(
          points1M.reduce((acc, p) => acc + p.incomingTons, 0).toFixed(2)
        ),
        availableYears,
        resolvedYear: null,
      };
    }

    // 3 Bulan atau 6 Bulan terakhir (berurutan per bulan kalender dengan carry-over saldo akurat)
    const monthCount = monthlyRange === '3M' ? 3 : 6;
    const startMonthDate = new Date(
      latestDate.getFullYear(),
      latestDate.getMonth() - (monthCount - 1),
      1
    );
    const startMonthKey = `${startMonthDate.getFullYear()}-${String(startMonthDate.getMonth() + 1).padStart(2, '0')}`;

    const monthInKg = new Map<string, number>();
    const monthOutKg = new Map<string, number>();
    const monthAdjKg = new Map<string, number>();
    let runningKg = 0;

    allDateKeys.forEach((dateKey) => {
      const mKey = dateKey.slice(0, 7);
      const inKg = incomingByDateKg.get(dateKey) || 0;
      const outKg = usageByDateKg.get(dateKey) || 0;
      const adjKg = adjustmentByDateKg.get(dateKey) || 0;
      if (mKey < startMonthKey) {
        runningKg += inKg - outKg - adjKg;
      } else {
        monthInKg.set(mKey, (monthInKg.get(mKey) || 0) + inKg);
        monthOutKg.set(mKey, (monthOutKg.get(mKey) || 0) + outKg);
        monthAdjKg.set(mKey, (monthAdjKg.get(mKey) || 0) + adjKg);
      }
    });

    const monthlyPoints: StockVsUsagePoint[] = [];
    for (let i = 0; i < monthCount; i++) {
      const mDate = new Date(startMonthDate.getFullYear(), startMonthDate.getMonth() + i, 1);
      const mKey = `${mDate.getFullYear()}-${String(mDate.getMonth() + 1).padStart(2, '0')}`;
      const openingKg = runningKg;
      const inKg = monthInKg.get(mKey) || 0;
      const outKg = monthOutKg.get(mKey) || 0;
      const adjKg = monthAdjKg.get(mKey) || 0;
      runningKg += inKg - outKg - adjKg;
      const openingStockTons = Math.max(0, Number((openingKg / 1000).toFixed(2)));
      const stockBalanceTons = Math.max(0, Number((runningKg / 1000).toFixed(2)));
      monthlyPoints.push({
        dateKey: mKey,
        shortLabel: mDate.toLocaleDateString('id-ID', { month: 'short', year: 'numeric' }),
        fullLabel: mDate.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' }),
        openingStockTons,
        incomingTons: Number((inKg / 1000).toFixed(2)),
        usageTons: Number((outKg / 1000).toFixed(2)),
        adjustmentTons: Number((adjKg / 1000).toFixed(2)),
        stockBalanceTons,
        isBelowSafety:
          stockBalanceTons <= 0 || (safetyStockTons > 0 && stockBalanceTons <= safetyStockTons),
        hasHistoricalOpeningGap: runningKg < 0,
      });
    }

    return {
      points: monthlyPoints,
      windowFallbackUsed: false,
      totalUsageInSeriesTons: Number(
        monthlyPoints.reduce((acc, p) => acc + p.usageTons, 0).toFixed(2)
      ),
      totalIncomingInSeriesTons: Number(
        monthlyPoints.reduce((acc, p) => acc + p.incomingTons, 0).toFixed(2)
      ),
      availableYears,
      resolvedYear: null,
    };
  }

  // Breakdown Tahunan per Tahun Pilihan (Jan s/d Des untuk tahun dipilih, agar grafik tren tetap terbaca utuh)
  if (periodMode === 'YEARLY' && yearlySelection !== 'ALL_YEARS' && availableYears.length > 0) {
    const targetYear =
      typeof yearlySelection === 'number' && availableYears.includes(yearlySelection)
        ? yearlySelection
        : availableYears[0];
    const yearPrefix = `${targetYear}-`;

    const monthInKg = new Map<string, number>();
    const monthOutKg = new Map<string, number>();
    const monthAdjKg = new Map<string, number>();
    let runningKg = 0;
    let maxDataMonthIdx = 0;

    allDateKeys.forEach((dateKey) => {
      const y = Number(dateKey.slice(0, 4));
      const inKg = incomingByDateKg.get(dateKey) || 0;
      const outKg = usageByDateKg.get(dateKey) || 0;
      const adjKg = adjustmentByDateKg.get(dateKey) || 0;
      if (y < targetYear) {
        runningKg += inKg - outKg - adjKg;
      } else if (dateKey.startsWith(yearPrefix)) {
        const mKey = dateKey.slice(0, 7);
        monthInKg.set(mKey, (monthInKg.get(mKey) || 0) + inKg);
        monthOutKg.set(mKey, (monthOutKg.get(mKey) || 0) + outKg);
        monthAdjKg.set(mKey, (monthAdjKg.get(mKey) || 0) + adjKg);
        const mIdx = Number(dateKey.slice(5, 7)) - 1;
        if (Number.isFinite(mIdx) && mIdx > maxDataMonthIdx) {
          maxDataMonthIdx = mIdx;
        }
      }
    });

    const endMonthIdx =
      targetYear < today.getFullYear()
        ? 11
        : targetYear === today.getFullYear()
          ? Math.max(today.getMonth(), maxDataMonthIdx)
          : maxDataMonthIdx;

    const yearlyMonthlyPoints: StockVsUsagePoint[] = [];
    for (let m = 0; m <= endMonthIdx; m++) {
      const mDate = new Date(targetYear, m, 1);
      const mKey = `${targetYear}-${String(m + 1).padStart(2, '0')}`;
      const openingKg = runningKg;
      const inKg = monthInKg.get(mKey) || 0;
      const outKg = monthOutKg.get(mKey) || 0;
      const adjKg = monthAdjKg.get(mKey) || 0;
      runningKg += inKg - outKg - adjKg;
      const openingStockTons = Math.max(0, Number((openingKg / 1000).toFixed(2)));
      const stockBalanceTons = Math.max(0, Number((runningKg / 1000).toFixed(2)));
      yearlyMonthlyPoints.push({
        dateKey: mKey,
        shortLabel: mDate.toLocaleDateString('id-ID', { month: 'short' }),
        fullLabel: mDate.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' }),
        openingStockTons,
        incomingTons: Number((inKg / 1000).toFixed(2)),
        usageTons: Number((outKg / 1000).toFixed(2)),
        adjustmentTons: Number((adjKg / 1000).toFixed(2)),
        stockBalanceTons,
        isBelowSafety:
          stockBalanceTons <= 0 || (safetyStockTons > 0 && stockBalanceTons <= safetyStockTons),
        hasHistoricalOpeningGap: runningKg < 0,
      });
    }

    return {
      points: yearlyMonthlyPoints,
      windowFallbackUsed: false,
      totalUsageInSeriesTons: Number(
        yearlyMonthlyPoints.reduce((acc, p) => acc + p.usageTons, 0).toFixed(2)
      ),
      totalIncomingInSeriesTons: Number(
        yearlyMonthlyPoints.reduce((acc, p) => acc + p.incomingTons, 0).toFixed(2)
      ),
      availableYears,
      resolvedYear: targetYear,
    };
  }

  // Grouped period aggregation: Mingguan / Bulanan / Tahunan (Antar Tahun)
  if (periodMode === 'WEEKLY' || periodMode === 'MONTHLY' || periodMode === 'YEARLY') {
    interface PeriodBucket {
      key: string;
      shortLabel: string;
      fullLabel: string;
      openingBalanceKg: number;
      inKg: number;
      outKg: number;
      adjKg: number;
      closingBalanceKg: number;
    }

    const buckets = new Map<string, PeriodBucket>();
    const spansMultipleYears = firstDate.getFullYear() !== latestDate.getFullYear();

    dailyRecords.forEach((rec) => {
      const d = rec.date;
      if (!d) return;

      let key = rec.dateKey;
      let shortLabel = rec.point.shortLabel;
      let fullLabel = rec.point.fullLabel;

      if (periodMode === 'WEEKLY') {
        const w = getIsoWeekRange(d);
        key = w.weekKey;
        shortLabel = spansMultipleYears
          ? `Mgg ${w.isoWeek} '${String(w.isoYear).slice(-2)}`
          : `Mgg ${w.isoWeek}`;
        fullLabel = `Minggu ${w.isoWeek} (${formatDdMm(w.start)} - ${formatDdMm(w.end)}/${w.end.getFullYear()})`;
      } else if (periodMode === 'MONTHLY') {
        const year = d.getFullYear();
        const month = d.getMonth();
        key = `${year}-${String(month + 1).padStart(2, '0')}`;
        const monthStart = new Date(year, month, 1);
        shortLabel = monthStart.toLocaleDateString('id-ID', {
          month: 'short',
          year: 'numeric',
        });
        fullLabel = monthStart.toLocaleDateString('id-ID', {
          month: 'long',
          year: 'numeric',
        });
      } else {
        const year = d.getFullYear();
        key = String(year);
        shortLabel = String(year);
        fullLabel = `Tahun ${year}`;
      }

      const existing = buckets.get(key);
      if (existing) {
        existing.inKg += rec.inKg;
        existing.outKg += rec.outKg;
        existing.adjKg += rec.adjKg;
        existing.closingBalanceKg = rec.closingBalanceKg;
      } else {
        buckets.set(key, {
          key,
          shortLabel,
          fullLabel,
          openingBalanceKg: rec.openingBalanceKg,
          inKg: rec.inKg,
          outKg: rec.outKg,
          adjKg: rec.adjKg,
          closingBalanceKg: rec.closingBalanceKg,
        });
      }
    });

    const groupedPoints: StockVsUsagePoint[] = Array.from(buckets.values()).map((b) => {
      const openingStockTons = Math.max(0, Number((b.openingBalanceKg / 1000).toFixed(2)));
      const stockBalanceTons = Math.max(0, Number((b.closingBalanceKg / 1000).toFixed(2)));
      return {
        dateKey: b.key,
        shortLabel: b.shortLabel,
        fullLabel: b.fullLabel,
        openingStockTons,
        incomingTons: Number((b.inKg / 1000).toFixed(2)),
        usageTons: Number((b.outKg / 1000).toFixed(2)),
        adjustmentTons: Number((b.adjKg / 1000).toFixed(2)),
        stockBalanceTons,
        isBelowSafety:
          stockBalanceTons <= 0 || (safetyStockTons > 0 && stockBalanceTons <= safetyStockTons),
        hasHistoricalOpeningGap: b.closingBalanceKg < 0,
      };
    });

    const totalUsageInSeriesTons = Number(
      groupedPoints.reduce((acc, p) => acc + p.usageTons, 0).toFixed(2)
    );
    const totalIncomingInSeriesTons = Number(
      groupedPoints.reduce((acc, p) => acc + p.incomingTons, 0).toFixed(2)
    );

    return {
      points: groupedPoints,
      windowFallbackUsed: false,
      totalUsageInSeriesTons,
      totalIncomingInSeriesTons,
      availableYears,
      resolvedYear: null,
    };
  }

  const fullPoints = dailyRecords.map((r) => r.point);

  // Apply window filter (7D / 30D / ALL) while preserving exact cumulative stock balances
  let points = fullPoints;
  let windowFallbackUsed = false;

  if (windowMode !== 'ALL') {
    const windowDays = windowMode === '7D' ? 7 : 30;
    const cutoffToday = new Date(today);
    cutoffToday.setDate(cutoffToday.getDate() - (windowDays - 1));
    const cutoffKey = formatLocalYmd(cutoffToday);

    const sliced = fullPoints.filter((p) => p.dateKey >= cutoffKey);
    const hasActivityInSlice = sliced.some((p) => p.incomingTons > 0 || p.usageTons > 0);

    if (sliced.length >= 2 && hasActivityInSlice) {
      points = sliced;
    } else {
      // Anchor window to the last N days of available data so chart stays meaningful
      const anchorEnd = parseLocalYmd(lastDataKey) || latestDate;
      const anchorCutoff = new Date(anchorEnd);
      anchorCutoff.setDate(anchorCutoff.getDate() - (windowDays - 1));
      const anchorCutoffKey = formatLocalYmd(anchorCutoff);
      const anchored = fullPoints.filter(
        (p) => p.dateKey >= anchorCutoffKey && p.dateKey <= lastDataKey
      );
      if (anchored.length >= 2) {
        points = anchored;
        windowFallbackUsed = true;
      } else {
        points = fullPoints.slice(-windowDays);
        windowFallbackUsed = true;
      }
    }
  }

  const totalUsageInSeriesTons = Number(
    points.reduce((acc, p) => acc + p.usageTons, 0).toFixed(2)
  );
  const totalIncomingInSeriesTons = Number(
    points.reduce((acc, p) => acc + p.incomingTons, 0).toFixed(2)
  );

  return {
    points,
    windowFallbackUsed,
    totalUsageInSeriesTons,
    totalIncomingInSeriesTons,
    availableYears,
    resolvedYear: null,
  };
}
