import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { CoalTransaction, PurchaseOrder } from '../types/coal';
import { calculateDuration } from './timeUtils';
import { formatDisplayTicketNumber } from './ticketUtils';

export interface WeeklyTxDetail {
  id: string;
  dateKey: string;
  dateLabel: string;
  shortDateLabel: string;
  dayRitIndex: number; // Rit 1, Rit 2, ... on that date
  ticketNumber: string;
  plateNumber: string;
  poNumber: string;
  suratJalanNo: string;
  timeLabel: string; // sortable HH:mm (entry reference)
  jamMasukLabel: string;
  jamKeluarLabel: string;
  durationSeconds: number;
  durationLabel: string;
  nettoKg: number;
  nettoTons: number;
}

export interface WeeklyDateBreakdownItem {
  dateKey: string; // YYYY-MM-DD
  dayName: string;
  dateLabel: string; // e.g., "Senin, 23 Nov 2026"
  shortDateLabel: string; // e.g., "23/11/2026"
  ritCount: number;
  totalNettoTons: number;
  avgTonsPerRit: number;
  poNumbers: string[];
  plateNumbers: string[];
  transactions: WeeklyTxDetail[];
}

export interface SupplierWeekBreakdown {
  weekKey: string; // e.g., "2026-W48"
  weekNumber: number;
  isoYear: number;
  shortLabel: string; // e.g., "W-48 (Nov)"
  rangeLabel: string; // e.g., "23/11/2026 - 29/11/2026"
  fullLabel: string; // e.g., "Minggu ke-48 · 23/11 - 29/11/2026"
  supplierKey: string;
  supplierName: string;
  ritCount: number;
  totalNettoKg: number;
  totalNettoTons: number;
  avgTonsPerRit: number;
  avgDurationLabel: string;
  activeDays: number;
  dailyRows: WeeklyDateBreakdownItem[];
  ritRows: WeeklyTxDetail[];
}

export interface SupplierWeeklySummaryRow {
  supplierKey: string;
  supplierName: string;
  totalNettoTons: number;
  totalRits: number;
  avgTonsPerRit: number;
  weekCount: number;
  weekLabels: string[];
  avgRitsPerWeek: number;
  avgTonsPerWeek: number;
  activeDays: number;
  weeks: SupplierWeekBreakdown[];
}

export interface WeeklyPeriodOption {
  weekKey: string;
  weekNumber: number;
  isoYear: number;
  shortLabel: string;
  rangeLabel: string;
  fullLabel: string;
}

export interface SupplierWeeklyReportData {
  allWeeks: WeeklyPeriodOption[];
  suppliers: SupplierWeeklySummaryRow[];
  grandTotalTons: number;
  grandTotalRits: number;
  grandAvgTonsPerRit: number;
  totalActiveDays: number;
}

const DAY_NAMES_ID = [
  'Minggu',
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
];

const MONTH_SHORT_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agt',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

const pad2 = (n: number) => String(n).padStart(2, '0');

export const getISOWeekInfo = (d: Date) => {
  const target = new Date(d.valueOf());
  const dayNr = (d.getDay() + 6) % 7;
  target.setDate(target.getDate() - dayNr + 3);
  const firstThursday = target.valueOf();
  target.setMonth(0, 1);
  if (target.getDay() !== 4) {
    target.setMonth(0, 1 + ((4 - target.getDay()) + 7) % 7);
  }
  const weekNumber = 1 + Math.ceil((firstThursday - target.valueOf()) / 604800000);
  const isoYear = target.getFullYear();

  const monday = new Date(d);
  const diffToMonday = (d.getDay() === 0 ? -6 : 1) - d.getDay();
  monday.setDate(d.getDate() + diffToMonday);
  monday.setHours(0, 0, 0, 0);

  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  sunday.setHours(23, 59, 59, 999);

  const rangeShort = `${pad2(monday.getDate())}/${pad2(monday.getMonth() + 1)} - ${pad2(sunday.getDate())}/${pad2(sunday.getMonth() + 1)}/${sunday.getFullYear()}`;
  const rangeFull = `${pad2(monday.getDate())}/${pad2(monday.getMonth() + 1)}/${monday.getFullYear()} - ${pad2(sunday.getDate())}/${pad2(sunday.getMonth() + 1)}/${sunday.getFullYear()}`;
  const weekKey = `${isoYear}-W${pad2(weekNumber)}`;
  const shortLabel = `W-${weekNumber} (${MONTH_SHORT_ID[d.getMonth()]})`;
  const fullLabel = `Minggu ke-${weekNumber} · ${rangeShort}`;

  return {
    weekKey,
    weekNumber,
    isoYear,
    monday,
    sunday,
    shortLabel,
    rangeShort,
    rangeFull,
    fullLabel,
  };
};

const getTxDate = (tx: CoalTransaction): Date | null => {
  const raw = tx.gateInTime || tx.weighOutTime || tx.gateOutTime || tx.createdAt;
  if (!raw) return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const getTxNettoKg = (tx: CoalTransaction): number => {
  if (typeof tx.nettoWeight === 'number' && tx.nettoWeight > 0) return Math.round(tx.nettoWeight);
  if (
    typeof tx.grossWeight === 'number' &&
    typeof tx.tareWeight === 'number' &&
    tx.grossWeight > tx.tareWeight
  ) {
    return Math.round(tx.grossWeight - tx.tareWeight);
  }
  if (typeof tx.nettoTons === 'number' && tx.nettoTons > 0) return Math.round(tx.nettoTons * 1000);
  if (typeof tx.suratJalanWeight === 'number' && tx.suratJalanWeight > 0) {
    return Math.round(tx.suratJalanWeight);
  }
  return 0;
};

const getTxNettoTon = (tx: CoalTransaction): number => {
  if (typeof tx.nettoTons === 'number' && tx.nettoTons > 0) return tx.nettoTons;
  if (typeof tx.nettoWeight === 'number' && tx.nettoWeight > 0) return tx.nettoWeight / 1000;
  if (
    typeof tx.grossWeight === 'number' &&
    typeof tx.tareWeight === 'number' &&
    tx.grossWeight > tx.tareWeight
  ) {
    return (tx.grossWeight - tx.tareWeight) / 1000;
  }
  if (typeof tx.suratJalanWeight === 'number' && tx.suratJalanWeight > 0) {
    return tx.suratJalanWeight / 1000;
  }
  return 0;
};

const formatKg = (val: number): string => Math.round(val).toLocaleString('id-ID');

const formatClockTime = (raw?: string): string => {
  if (!raw) return '-';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '-';
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

const formatDurationCompact = (totalSeconds: number): string => {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '-';
  const totalMins = Math.round(totalSeconds / 60);
  if (totalMins <= 0) return `${Math.round(totalSeconds)} dtk`;
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hrs > 0) return mins > 0 ? `${hrs}j ${mins}m` : `${hrs}j`;
  return `${mins} mnt`;
};

const formatTon = (val: number, decimals = 2): string =>
  val.toLocaleString('id-ID', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

export function buildWeeklySupplierBreakdown(
  transactions: CoalTransaction[],
  purchaseOrders: PurchaseOrder[],
  options?: {
    supplierName?: string; // 'ALL' or exact supplierName
    weekKey?: string; // 'ALL' or e.g. '2026-W48'
  }
): SupplierWeeklyReportData {
  const poNumberById = new Map<string, string>();
  purchaseOrders.forEach((po) => {
    if (po.id && po.poNumber) {
      poNumberById.set(po.id, po.poNumber);
    }
  });

  const targetSupplier =
    options?.supplierName && options.supplierName !== 'ALL'
      ? options.supplierName.trim().toLowerCase()
      : null;
  const targetWeek =
    options?.weekKey && options.weekKey !== 'ALL' ? options.weekKey : null;

  const allWeeksMap = new Map<string, WeeklyPeriodOption>();
  const globalDaySet = new Set<string>();

  type DayAcc = {
    dateKey: string;
    dayName: string;
    dateLabel: string;
    shortDateLabel: string;
    ritCount: number;
    totalNettoTons: number;
    poSet: Set<string>;
    plateSet: Set<string>;
    transactions: WeeklyTxDetail[];
  };

  type WeekAcc = {
    weekKey: string;
    weekNumber: number;
    isoYear: number;
    shortLabel: string;
    rangeLabel: string;
    fullLabel: string;
    supplierKey: string;
    supplierName: string;
    ritCount: number;
    totalNettoKg: number;
    totalNettoTons: number;
    dayMap: Map<string, DayAcc>;
  };

  type SupplierAcc = {
    supplierKey: string;
    supplierName: string;
    totalNettoTons: number;
    totalRits: number;
    daySet: Set<string>;
    weekMap: Map<string, WeekAcc>;
  };

  const supplierMap = new Map<string, SupplierAcc>();

  transactions.forEach((tx) => {
    if (tx.status === 'REJECTED') return;
    const netto = getTxNettoTon(tx);
    const nettoKg = getTxNettoKg(tx);
    if (tx.status !== 'COMPLETED' && netto <= 0) return;

    const dt = getTxDate(tx);
    if (!dt) return;

    const rawSupplier = (tx.supplierName || 'Tanpa Nama Supplier').trim();
    const supKey = rawSupplier.toLowerCase();
    const wk = getISOWeekInfo(dt);

    // Collect all weeks available (filtered by supplier if selected, so week picker stays relevant)
    if (!targetSupplier || supKey === targetSupplier) {
      if (!allWeeksMap.has(wk.weekKey)) {
        allWeeksMap.set(wk.weekKey, {
          weekKey: wk.weekKey,
          weekNumber: wk.weekNumber,
          isoYear: wk.isoYear,
          shortLabel: wk.shortLabel,
          rangeLabel: wk.rangeFull,
          fullLabel: wk.fullLabel,
        });
      }
    }

    if (targetSupplier && supKey !== targetSupplier) return;
    if (targetWeek && wk.weekKey !== targetWeek) return;

    const dateKey = `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
    const dayName = DAY_NAMES_ID[dt.getDay()];
    const dateLabel = `${dayName}, ${pad2(dt.getDate())} ${MONTH_SHORT_ID[dt.getMonth()]} ${dt.getFullYear()}`;
    const shortDateLabel = `${pad2(dt.getDate())}/${pad2(dt.getMonth() + 1)}/${dt.getFullYear()}`;
    const timeLabel = `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
    const startTs = tx.gateInTime || tx.weighInTime;
    const endTs = tx.gateOutTime || tx.weighOutTime;
    const jamMasukLabel = formatClockTime(startTs);
    const jamKeluarLabel = formatClockTime(endTs);
    const durationRes = startTs && endTs ? calculateDuration(startTs, endTs) : null;
    const durationSeconds = durationRes ? durationRes.totalSeconds : 0;
    const durationLabel =
      durationSeconds > 0 ? formatDurationCompact(durationSeconds) : '-';

    globalDaySet.add(dateKey);

    if (!supplierMap.has(supKey)) {
      supplierMap.set(supKey, {
        supplierKey: supKey,
        supplierName: rawSupplier,
        totalNettoTons: 0,
        totalRits: 0,
        daySet: new Set<string>(),
        weekMap: new Map<string, WeekAcc>(),
      });
    }
    const supAcc = supplierMap.get(supKey)!;
    supAcc.totalNettoTons += netto;
    supAcc.totalRits += 1;
    supAcc.daySet.add(dateKey);

    if (!supAcc.weekMap.has(wk.weekKey)) {
      supAcc.weekMap.set(wk.weekKey, {
        weekKey: wk.weekKey,
        weekNumber: wk.weekNumber,
        isoYear: wk.isoYear,
        shortLabel: wk.shortLabel,
        rangeLabel: wk.rangeFull,
        fullLabel: wk.fullLabel,
        supplierKey: supKey,
        supplierName: rawSupplier,
        ritCount: 0,
        totalNettoKg: 0,
        totalNettoTons: 0,
        dayMap: new Map<string, DayAcc>(),
      });
    }
    const weekAcc = supAcc.weekMap.get(wk.weekKey)!;
    weekAcc.ritCount += 1;
    weekAcc.totalNettoKg += nettoKg;
    weekAcc.totalNettoTons += netto;

    if (!weekAcc.dayMap.has(dateKey)) {
      weekAcc.dayMap.set(dateKey, {
        dateKey,
        dayName,
        dateLabel,
        shortDateLabel,
        ritCount: 0,
        totalNettoTons: 0,
        poSet: new Set<string>(),
        plateSet: new Set<string>(),
        transactions: [],
      });
    }
    const dayAcc = weekAcc.dayMap.get(dateKey)!;
    dayAcc.ritCount += 1;
    dayAcc.totalNettoTons += netto;

    const poNumber =
      tx.poNumber?.trim() || (tx.poId ? poNumberById.get(tx.poId) : undefined) || '-';
    if (poNumber && poNumber !== '-') {
      dayAcc.poSet.add(poNumber);
    }
    const plate = (tx.vehiclePlate || '-').trim().toUpperCase();
    if (plate && plate !== '-') {
      dayAcc.plateSet.add(plate);
    }

    dayAcc.transactions.push({
      id: tx.id,
      dateKey,
      dateLabel,
      shortDateLabel,
      dayRitIndex: 0,
      ticketNumber: formatDisplayTicketNumber(tx.ticketNumber) || '-',
      plateNumber: plate,
      poNumber,
      suratJalanNo: tx.suratJalanNumber || '-',
      timeLabel,
      jamMasukLabel,
      jamKeluarLabel,
      durationSeconds,
      durationLabel,
      nettoKg,
      nettoTons: netto,
    });
  });

  const suppliers: SupplierWeeklySummaryRow[] = Array.from(supplierMap.values())
    .map((sup) => {
      const weeks: SupplierWeekBreakdown[] = Array.from(sup.weekMap.values())
        .sort((a, b) => b.weekKey.localeCompare(a.weekKey))
        .map((wk) => {
          const dailyRows: WeeklyDateBreakdownItem[] = Array.from(wk.dayMap.values())
            .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
            .map((day) => {
              const sortedTxs = [...day.transactions]
                .sort((a, b) => a.timeLabel.localeCompare(b.timeLabel))
                .map((tx, idx) => ({
                  ...tx,
                  dayRitIndex: idx + 1,
                }));

              return {
                dateKey: day.dateKey,
                dayName: day.dayName,
                dateLabel: day.dateLabel,
                shortDateLabel: day.shortDateLabel,
                ritCount: day.ritCount,
                totalNettoTons: day.totalNettoTons,
                avgTonsPerRit: day.ritCount > 0 ? day.totalNettoTons / day.ritCount : 0,
                poNumbers: Array.from(day.poSet).sort(),
                plateNumbers: Array.from(day.plateSet),
                transactions: sortedTxs,
              };
            });

          const ritRows: WeeklyTxDetail[] = dailyRows.flatMap((d) => d.transactions);
          const validDurations = ritRows.map((r) => r.durationSeconds).filter((s) => s > 0);
          const avgDurationSec =
            validDurations.length > 0
              ? validDurations.reduce((acc, s) => acc + s, 0) / validDurations.length
              : 0;

          return {
            weekKey: wk.weekKey,
            weekNumber: wk.weekNumber,
            isoYear: wk.isoYear,
            shortLabel: wk.shortLabel,
            rangeLabel: wk.rangeLabel,
            fullLabel: wk.fullLabel,
            supplierKey: wk.supplierKey,
            supplierName: wk.supplierName,
            ritCount: wk.ritCount,
            totalNettoKg: wk.totalNettoKg,
            totalNettoTons: wk.totalNettoTons,
            avgTonsPerRit: wk.ritCount > 0 ? wk.totalNettoTons / wk.ritCount : 0,
            avgDurationLabel: formatDurationCompact(avgDurationSec),
            activeDays: dailyRows.length,
            dailyRows,
            ritRows,
          };
        });

      const weekCount = Math.max(1, weeks.length);
      return {
        supplierKey: sup.supplierKey,
        supplierName: sup.supplierName,
        totalNettoTons: sup.totalNettoTons,
        totalRits: sup.totalRits,
        avgTonsPerRit: sup.totalRits > 0 ? sup.totalNettoTons / sup.totalRits : 0,
        weekCount: weeks.length,
        weekLabels: weeks.map((w) => w.shortLabel),
        avgRitsPerWeek: sup.totalRits / weekCount,
        avgTonsPerWeek: sup.totalNettoTons / weekCount,
        activeDays: sup.daySet.size,
        weeks,
      };
    })
    .sort((a, b) => b.totalNettoTons - a.totalNettoTons);

  const grandTotalTons = suppliers.reduce((s, item) => s + item.totalNettoTons, 0);
  const grandTotalRits = suppliers.reduce((s, item) => s + item.totalRits, 0);
  const grandAvgTonsPerRit = grandTotalRits > 0 ? grandTotalTons / grandTotalRits : 0;

  const allWeeks = Array.from(allWeeksMap.values()).sort((a, b) =>
    b.weekKey.localeCompare(a.weekKey)
  );

  return {
    allWeeks,
    suppliers,
    grandTotalTons,
    grandTotalRits,
    grandAvgTonsPerRit,
    totalActiveDays: globalDaySet.size,
  };
}

export function exportWeeklySupplierPdf(
  report: SupplierWeeklyReportData,
  options: {
    selectedSupplierLabel: string;
    selectedWeekLabel: string;
    includeTxDetails: boolean;
  }
): void {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;

  const now = new Date();
  const printedAt = `${pad2(now.getDate())}/${pad2(now.getMonth() + 1)}/${now.getFullYear()} ${pad2(now.getHours())}:${pad2(now.getMinutes())} WIB`;

  // Top Header Band
  doc.setFillColor(15, 23, 42); // slate-900
  doc.rect(0, 0, pageWidth, 29, 'F');
  doc.setFillColor(245, 158, 11); // amber-500 accent bar
  doc.rect(0, 29, pageWidth, 1.8, 'F');

  doc.setTextColor(251, 191, 36);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('SIMOTUBA · SISTEM MONITORING OPERASIONAL BATUBARA', marginX, 8.2);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.text('PT SANTOS JAYA ABADI', marginX, 14.4);

  doc.setTextColor(226, 232, 240);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('RINCIAN PENGIRIMAN BATUBARA PER MINGGU', marginX, 20.2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(203, 213, 225);
  doc.text('Breakdown Pengiriman Mingguan & Harian (Tanggal) per Supplier', marginX, 25.2);

  doc.setFontSize(8);
  doc.setTextColor(253, 230, 138);
  doc.text(`Dicetak: ${printedAt}`, pageWidth - marginX, 11.5, { align: 'right' });
  doc.setTextColor(226, 232, 240);
  doc.text(`Supplier: ${options.selectedSupplierLabel}`, pageWidth - marginX, 17.5, {
    align: 'right',
  });
  doc.text(`Periode: ${options.selectedWeekLabel}`, pageWidth - marginX, 22.8, {
    align: 'right',
  });

  let cursorY = 36;

  // KPI Summary Cards Row (4 boxes)
  const kpis = [
    {
      label: 'TOTAL REALISASI',
      value: `${formatTon(report.grandTotalTons)} Ton`,
      sub: `${report.grandTotalRits} Ritase`,
    },
    {
      label: 'RATA-RATA / RIT',
      value: `${formatTon(report.grandAvgTonsPerRit)} Ton`,
      sub: 'Muatan netto rata-rata',
    },
    {
      label: 'SUPPLIER AKTIF',
      value: `${report.suppliers.length} Supplier`,
      sub: `${report.allWeeks.length} Minggu tercatat`,
    },
    {
      label: 'HARI AKTIF KIRIM',
      value: `${report.totalActiveDays} Hari`,
      sub: 'Sesuai filter aktif',
    },
  ];

  const gap = 3;
  const cardW = (contentWidth - gap * 3) / 4;
  kpis.forEach((kpi, idx) => {
    const x = marginX + idx * (cardW + gap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, cursorY, cardW, 17.5, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text(kpi.label, x + 2.8, cursorY + 4.8);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(kpi.value, x + 2.8, cursorY + 10.8);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(71, 85, 105);
    doc.text(kpi.sub, x + 2.8, cursorY + 15.2);
  });

  cursorY += 23;

  // Section 1: Ringkasan Rata-Rata Per Supplier
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('1. Ringkasan Rata-Rata Pengiriman Per Supplier (Per Minggu)', marginX, cursorY);
  cursorY += 2.5;

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    head: [
      [
        'Nama Supplier',
        'Minggu Aktif',
        'Hari Aktif',
        'Rata-Rata / Rit',
        'Rata-Rata / Minggu',
        'Total Realisasi',
      ],
    ],
    body: report.suppliers.map((sup) => [
      sup.supplierName,
      sup.weekLabels.join(', '),
      `${sup.activeDays} Hr`,
      `${formatTon(sup.avgTonsPerRit)} Ton/Rit`,
      `${sup.avgRitsPerWeek.toFixed(1)} Rit (${formatTon(sup.avgTonsPerWeek, 1)} T)`,
      `${formatTon(sup.totalNettoTons)} Ton (${sup.totalRits} Rit)`,
    ]),
    styles: {
      fontSize: 8,
      cellPadding: 2.4,
      textColor: [15, 23, 42],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [30, 41, 59],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.5,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 46 },
      2: { halign: 'center', cellWidth: 16 },
      3: { halign: 'right', cellWidth: 26 },
      4: { halign: 'right', cellWidth: 32 },
      5: { halign: 'right', fontStyle: 'bold', cellWidth: 34 },
    },
  });

  cursorY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY) + 8;

  // Section 2: Breakdown Per Minggu & Tanggal
  const ensureSpace = (neededMm: number) => {
    if (cursorY + neededMm > pageHeight - 18) {
      doc.addPage();
      cursorY = 16;
    }
  };

  ensureSpace(18);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('2. Breakdown Rincian Per Minggu & Data Tanggal Pengiriman', marginX, cursorY);
  cursorY += 4.5;

  report.suppliers.forEach((sup) => {
    ensureSpace(22);

    // Supplier Sub-header strip
    doc.setFillColor(254, 243, 199); // amber-100
    doc.setDrawColor(245, 158, 11);
    doc.setLineWidth(0.35);
    doc.roundedRect(marginX, cursorY, contentWidth, 7.5, 1.5, 1.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(120, 53, 15);
    doc.text(sup.supplierName, marginX + 3, cursorY + 5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `Total: ${formatTon(sup.totalNettoTons)} Ton · ${sup.totalRits} Rit · Rata-Rata ${formatTon(sup.avgTonsPerRit)} Ton/Rit`,
      pageWidth - marginX - 3,
      cursorY + 5,
      { align: 'right' }
    );
    cursorY += 10;

    sup.weeks.forEach((wk) => {
      ensureSpace(24);

      // Week Title Bar
      doc.setFillColor(241, 245, 249);
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.25);
      doc.rect(marginX, cursorY, contentWidth, 6.2, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(15, 23, 42);
      doc.text(`${wk.shortLabel}  |  ${wk.fullLabel}`, marginX + 2.5, cursorY + 4.3);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(5, 150, 105);
      doc.text(
        `${wk.activeDays} Hari Aktif · ${wk.ritCount} Rit · ${formatTon(wk.totalNettoTons)} Ton`,
        pageWidth - marginX - 2.5,
        cursorY + 4.3,
        { align: 'right' }
      );
      cursorY += 6.6;

      // Individual Per-Rit rows for this week
      const bodyRows: (string | { content: string; colSpan?: number; styles?: Record<string, unknown> })[][] = [];

      wk.ritRows.forEach((rit, rIdx) => {
        const ticketAndSj =
          rit.suratJalanNo && rit.suratJalanNo !== '-'
            ? `${rit.ticketNumber} · SJ ${rit.suratJalanNo}`
            : rit.ticketNumber;

        bodyRows.push([
          String(rIdx + 1),
          rit.dateLabel,
          `Rit ${rit.dayRitIndex}`,
          rit.jamMasukLabel,
          rit.jamKeluarLabel,
          rit.durationLabel,
          rit.plateNumber,
          rit.poNumber,
          ticketAndSj,
          `${formatKg(rit.nettoKg)} Kg`,
          `${formatTon(rit.nettoTons)} Ton`,
        ]);
      });

      // Subtotal row for the week
      const avgDurText = wk.avgDurationLabel !== '-' ? ` · Avg Durasi ${wk.avgDurationLabel}` : '';
      bodyRows.push([
        {
          content: `Subtotal ${wk.shortLabel} (${wk.ritCount} Rit · ${wk.activeDays} Hari Aktif · Rata-Rata ${formatTon(wk.avgTonsPerRit)} Ton/Rit${avgDurText})`,
          colSpan: 9,
          styles: { fontStyle: 'bold', fillColor: [236, 253, 245], textColor: [6, 95, 70] },
        },
        {
          content: `${formatKg(wk.totalNettoKg)} Kg`,
          styles: { fontStyle: 'bold', halign: 'right', fillColor: [236, 253, 245], textColor: [6, 95, 70] },
        },
        {
          content: `${formatTon(wk.totalNettoTons)} Ton`,
          styles: { fontStyle: 'bold', halign: 'right', fillColor: [236, 253, 245], textColor: [6, 95, 70] },
        },
      ]);

      autoTable(doc, {
        startY: cursorY,
        margin: { left: marginX, right: marginX },
        head: [['No', 'Hari & Tanggal', 'Rit', 'Jam Masuk', 'Jam Keluar', 'Durasi', 'No. Polisi', 'No. PO', 'No. Tiket / SJ', 'Netto (Kg)', 'Tonase Netto']],
        body: bodyRows,
        styles: {
          fontSize: 7.8,
          cellPadding: 2,
          textColor: [15, 23, 42],
          lineColor: [226, 232, 240],
          lineWidth: 0.2,
          valign: 'middle',
        },
        headStyles: {
          fillColor: [51, 65, 85],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 7.5,
        },
        alternateRowStyles: {
          fillColor: [248, 250, 252],
        },
        columnStyles: {
          0: { halign: 'center', cellWidth: 9 },
          1: { fontStyle: 'bold', cellWidth: 34 },
          2: { halign: 'center', cellWidth: 13 },
          3: { halign: 'center', cellWidth: 18 },
          4: { halign: 'center', cellWidth: 18 },
          5: { halign: 'center', fontStyle: 'bold', cellWidth: 19 },
          6: { fontStyle: 'bold', cellWidth: 25 },
          7: { cellWidth: 24 },
          8: { cellWidth: 'auto' },
          9: { halign: 'right', cellWidth: 26 },
          10: { halign: 'right', fontStyle: 'bold', cellWidth: 26 },
        },
      });

      cursorY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY) + 5;
    });

    cursorY += 2;
  });

  // Page numbers & footer on every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageHeight - 12, pageWidth - marginX, pageHeight - 12);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'SIMOTUBA · Sistem Monitoring Operasional Batubara · Data 100% dari transaksi riil',
      marginX,
      pageHeight - 7.5
    );
    doc.text(`Halaman ${p} dari ${totalPages}`, pageWidth - marginX, pageHeight - 7.5, {
      align: 'right',
    });
  }

  const safeSlug = (val: string) =>
    val
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32) || 'Semua';

  const dateStamp = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}`;
  const fileName = `SIMOTUBA_Breakdown_Mingguan_${safeSlug(options.selectedSupplierLabel)}_${safeSlug(options.selectedWeekLabel)}_${dateStamp}.pdf`;
  doc.save(fileName);
}
