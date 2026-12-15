import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ArrivalSchedule, CoalTransaction, PurchaseOrder } from '../types/coal';
import { formatGarCalorieDisplay } from './garCalorieUtils';
import { formatDisplayTicketNumber } from './ticketUtils';
import { resolveTransactionRitInfo } from './ritUtils';
import { getISOWeekInfo } from './weeklySupplierPdfUtils';
import { calculateDuration, extractTimeOfDay, formatCheckpointDate } from './timeUtils';

export interface ReceivedPoGroupSummary {
  poKey: string;
  poNumber: string;
  supplierName: string;
  matchedPo?: PurchaseOrder;
  targetTonnageKg: number;
  receivedTonnageKg: number;
  receivedTonnageTons: number;
  remainingKg: number;
  realizationPct: number;
  ritCount: number;
  transactions: CoalTransaction[];
  latestTimeMs: number;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

const formatKg = (kg: number) =>
  Math.round(kg).toLocaleString('id-ID');

const formatTon = (tons: number, digits = 2) =>
  Number(tons || 0).toLocaleString('id-ID', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });

const formatWibClock = (ts?: string): string => {
  const tod = extractTimeOfDay(ts);
  if (!tod) return '-';
  return `${pad2(tod.hour)}:${pad2(tod.minute)} WIB`;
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

export interface ReceivedTxTimingInfo {
  jamMasukLabel: string;
  jamKeluarLabel: string;
  jamKeluarPdfLabel: string;
  durationSeconds: number;
  durationLabel: string;
}

export function getReceivedTxTimingInfo(tx: CoalTransaction): ReceivedTxTimingInfo {
  const startTs = tx.gateInTime || tx.weighInTime;
  const endTs = tx.gateOutTime || (tx.status === 'COMPLETED' ? tx.weighOutTime : undefined);

  const jamMasukLabel = formatWibClock(startTs);
  const jamKeluarLabel = formatWibClock(endTs);

  let jamKeluarPdfLabel = jamKeluarLabel;
  if (startTs && endTs && jamKeluarLabel !== '-') {
    const startDate = formatCheckpointDate(startTs);
    const endDate = formatCheckpointDate(endTs);
    if (startDate !== '-' && endDate !== '-' && endDate !== startDate) {
      jamKeluarPdfLabel = `${jamKeluarLabel}\n(${endDate.slice(0, 5)})`;
    }
  }

  const dur = startTs && endTs ? calculateDuration(startTs, endTs) : null;
  const durationSeconds = dur ? dur.totalSeconds : 0;
  const durationLabel =
    durationSeconds > 0
      ? formatDurationCompact(durationSeconds)
      : startTs && endTs && jamMasukLabel !== '-' && jamKeluarLabel !== '-'
        ? '0 mnt'
        : '-';

  return {
    jamMasukLabel,
    jamKeluarLabel,
    jamKeluarPdfLabel,
    durationSeconds,
    durationLabel,
  };
}

const getTxReceivedKg = (tx: CoalTransaction): number => {
  if (typeof tx.nettoWeight === 'number' && tx.nettoWeight > 0) return tx.nettoWeight;
  if (typeof tx.nettoTons === 'number' && tx.nettoTons > 0) return Math.round(tx.nettoTons * 1000);
  if (
    typeof tx.grossWeight === 'number' &&
    typeof tx.tareWeight === 'number' &&
    tx.grossWeight > tx.tareWeight
  ) {
    return tx.grossWeight - tx.tareWeight;
  }
  return 0;
};

export const isReceivedCoalTransaction = (tx: CoalTransaction): boolean => {
  if (tx.status === 'REJECTED') return false;
  if (tx.status === 'COMPLETED' || tx.status === 'GATE_OUT') return true;
  if (Boolean(tx.weighOutTime) || getTxReceivedKg(tx) > 0) return true;
  return false;
};

export function buildReceivedPoGroups(
  transactions: CoalTransaction[],
  purchaseOrders: PurchaseOrder[]
): ReceivedPoGroupSummary[] {
  const groups = new Map<string, { poNumber: string; supplierName: string; matchedPo?: PurchaseOrder; txs: CoalTransaction[] }>();

  transactions.forEach((tx) => {
    if (!isReceivedCoalTransaction(tx)) return;
    const rawPoNumber = (tx.poNumber || '').trim();
    const matchedPo =
      (tx.poId ? purchaseOrders.find((p) => p.id === tx.poId) : undefined) ||
      purchaseOrders.find(
        (p) => (p.poNumber || '').trim().toUpperCase() === rawPoNumber.toUpperCase()
      );

    const poNumber = rawPoNumber || matchedPo?.poNumber || tx.poId || 'TANPA-PO';
    const key = poNumber.trim().toUpperCase();
    const supplierName = (tx.supplierName || matchedPo?.supplierName || 'Supplier Tidak Diketahui').trim();

    const existing = groups.get(key);
    if (existing) {
      existing.txs.push(tx);
      if (!existing.matchedPo && matchedPo) existing.matchedPo = matchedPo;
    } else {
      groups.set(key, {
        poNumber,
        supplierName,
        matchedPo,
        txs: [tx],
      });
    }
  });

  const summaries: ReceivedPoGroupSummary[] = Array.from(groups.entries()).map(([poKey, grp]) => {
    const sortedTxs = [...grp.txs].sort((a, b) => {
      const ta = new Date(a.gateInTime || a.weighOutTime || a.createdAt || 0).getTime() || 0;
      const tb = new Date(b.gateInTime || b.weighOutTime || b.createdAt || 0).getTime() || 0;
      if (ta !== tb) return ta - tb;
      return (a.id || '').localeCompare(b.id || '');
    });

    const receivedTonnageKg = sortedTxs.reduce((sum, tx) => sum + getTxReceivedKg(tx), 0);
    const receivedTonnageTons = receivedTonnageKg / 1000;
    const targetTonnageKg = Math.max(0, Number(grp.matchedPo?.targetTonnage || 0));
    const remainingKg = targetTonnageKg > 0 ? targetTonnageKg - receivedTonnageKg : 0;
    const realizationPct =
      targetTonnageKg > 0 ? Number(((receivedTonnageKg / targetTonnageKg) * 100).toFixed(1)) : 0;
    const latestTimeMs = sortedTxs.reduce((max, tx) => {
      const t = new Date(tx.gateInTime || tx.weighOutTime || tx.createdAt || 0).getTime() || 0;
      return t > max ? t : max;
    }, 0);

    return {
      poKey,
      poNumber: grp.poNumber,
      supplierName: grp.supplierName,
      matchedPo: grp.matchedPo,
      targetTonnageKg,
      receivedTonnageKg,
      receivedTonnageTons,
      remainingKg,
      realizationPct,
      ritCount: sortedTxs.length,
      transactions: sortedTxs,
      latestTimeMs,
    };
  });

  return summaries.sort((a, b) => {
    if (b.latestTimeMs !== a.latestTimeMs) return b.latestTimeMs - a.latestTimeMs;
    return a.poNumber.localeCompare(b.poNumber, 'id');
  });
}

export function exportReceivedPoPdf(params: {
  poGroups: ReceivedPoGroupSummary[];
  allTransactions: CoalTransaction[];
  schedules: ArrivalSchedule[];
  getPoWeightKg: (tx: CoalTransaction) => number;
  selectedSupplierLabel?: string;
  singlePoNumber?: string;
  periodLabel?: string;
}): void {
  const {
    poGroups,
    allTransactions,
    schedules,
    getPoWeightKg,
    selectedSupplierLabel,
    singlePoNumber,
    periodLabel,
  } = params;

  if (poGroups.length === 0) return;

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 10;
  const contentWidth = pageWidth - marginX * 2;
  const now = new Date();
  const printedAt = `${pad2(now.getDate())}/${pad2(now.getMonth() + 1)}/${now.getFullYear()} ${pad2(
    now.getHours()
  )}:${pad2(now.getMinutes())} WIB`;

  // Top Header Banner
  doc.setFillColor(15, 23, 42); // slate-900
  doc.rect(0, 0, pageWidth, 28.5, 'F');

  doc.setFillColor(245, 158, 11); // amber-500 accent bar
  doc.rect(0, 28.5, pageWidth, 1.3, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(251, 191, 36);
  doc.text('SIMOTUBA · SISTEM MONITORING OPERASIONAL BATUBARA', marginX, 7.6);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(255, 255, 255);
  doc.text('PT SANTOS JAYA ABADI', marginX, 13.4);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(226, 232, 240);
  const titleText = singlePoNumber
    ? `REKAP PENERIMAAN BATUBARA PO ${singlePoNumber}`
    : 'REKAP PENERIMAAN BATUBARA PER KODE PO';
  doc.text(titleText, marginX, 19.2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(203, 213, 225);
  const subtitleParts: string[] = [];
  if (singlePoNumber && poGroups[0]) {
    subtitleParts.push(`Supplier: ${poGroups[0].supplierName}`);
    if (poGroups[0].matchedPo?.specs?.calorieMin) {
      subtitleParts.push(
        `GAR/Kalori: ${formatGarCalorieDisplay(poGroups[0].matchedPo.specs.calorieMin)} kcal`
      );
    }
  } else {
    subtitleParts.push(`Total ${poGroups.length} Kode PO Diterima`);
    if (selectedSupplierLabel) {
      subtitleParts.push(`Filter Supplier: ${selectedSupplierLabel}`);
    }
  }
  if (periodLabel) {
    subtitleParts.push(`Periode: ${periodLabel}`);
  }
  doc.text(subtitleParts.join('  ·  '), marginX, 24.4);
  doc.text(`Dicetak: ${printedAt}`, pageWidth - marginX, 24.4, { align: 'right' });

  // KPI Summary Cards
  const totalNettoKg = poGroups.reduce((s, g) => s + g.receivedTonnageKg, 0);
  const totalNettoTons = totalNettoKg / 1000;
  const totalTargetKg = poGroups.reduce((s, g) => s + g.targetTonnageKg, 0);
  const totalRits = poGroups.reduce((s, g) => s + g.ritCount, 0);
  const avgTonsPerRit = totalRits > 0 ? totalNettoTons / totalRits : 0;
  const totalRealizationPct =
    totalTargetKg > 0 ? Number(((totalNettoKg / totalTargetKg) * 100).toFixed(1)) : 0;
  const totalRemainingTons = totalTargetKg > 0 ? (totalTargetKg - totalNettoKg) / 1000 : 0;

  let cursorY = 34;
  const kpis = [
    {
      label: 'TOTAL DITERIMA (NETTO)',
      value: `${formatTon(totalNettoTons)} Ton`,
      sub: `${formatKg(totalNettoKg)} Kg · ${totalRits} Ritase`,
    },
    {
      label: 'TARGET KONTRAK PO',
      value: totalTargetKg > 0 ? `${formatTon(totalTargetKg / 1000)} Ton` : '-',
      sub:
        totalTargetKg > 0
          ? `${totalRealizationPct}% Terealisasi`
          : 'Target PO belum ditautkan',
    },
    {
      label: totalTargetKg > 0 && totalRemainingTons < 0 ? 'KELEBIHAN TERIMA' : 'SISA SALDO PO',
      value:
        totalTargetKg > 0
          ? `${formatTon(Math.abs(totalRemainingTons))} Ton`
          : '-',
      sub:
        totalTargetKg > 0
          ? totalRemainingTons <= 0
            ? 'Kuota PO terpenuhi'
            : `${formatKg(Math.abs(totalTargetKg - totalNettoKg))} Kg tersisa`
          : `${poGroups.length} Kode PO`,
    },
    {
      label: 'RATA-RATA MUATAN / RIT',
      value: `${formatTon(avgTonsPerRit)} Ton`,
      sub: `${poGroups.length} Kode PO · ${totalRits} Pengiriman`,
    },
  ];

  const gap = 3;
  const cardW = (contentWidth - gap * 3) / 4;
  kpis.forEach((kpi, idx) => {
    const x = marginX + idx * (cardW + gap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, cursorY, cardW, 17, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text(kpi.label, x + 2.8, cursorY + 4.8);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(kpi.value, x + 2.8, cursorY + 10.6);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(71, 85, 105);
    doc.text(kpi.sub, x + 2.8, cursorY + 14.9);
  });

  cursorY += 22.5;

  const ensureSpace = (neededMm: number) => {
    if (cursorY + neededMm > pageHeight - 18) {
      doc.addPage();
      cursorY = 14;
    }
  };

  // Render Each Kode PO Section
  poGroups.forEach((group, gIdx) => {
    ensureSpace(26);

    // PO Header Strip
    doc.setFillColor(254, 243, 199); // amber-100
    doc.setDrawColor(245, 158, 11);
    doc.setLineWidth(0.35);
    doc.roundedRect(marginX, cursorY, contentWidth, 8.2, 1.5, 1.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(120, 53, 15);
    doc.text(
      `${gIdx + 1}. KODE PO: ${group.poNumber}  ·  ${group.supplierName}`,
      marginX + 3,
      cursorY + 5.3
    );

    const poRightSummary =
      group.targetTonnageKg > 0
        ? `Diterima: ${formatTon(group.receivedTonnageTons)} / ${formatTon(
            group.targetTonnageKg / 1000
          )} Ton (${group.realizationPct}%) · ${group.ritCount} Rit`
        : `Diterima: ${formatTon(group.receivedTonnageTons)} Ton · ${group.ritCount} Rit`;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text(poRightSummary, pageWidth - marginX - 3, cursorY + 5.3, { align: 'right' });

    cursorY += 10;

    let totalSjKg = 0;
    let totalPoTargetPerRitKg = 0;
    let totalDurationSec = 0;
    let timedRitCount = 0;
    const tolLimit = Number(group.matchedPo?.tolerancePercentage || 5);

    const bodyRows: (string | { content: string; colSpan?: number; styles?: Record<string, unknown> })[][] =
      group.transactions.map((tx, idx) => {
        const dtRaw = tx.gateInTime || tx.suratJalanDate;
        const dt = dtRaw ? new Date(dtRaw) : null;
        const validDt = dt && !Number.isNaN(dt.getTime()) ? dt : null;
        const tglStr = validDt
          ? `${pad2(validDt.getDate())}/${pad2(validDt.getMonth() + 1)}/${validDt.getFullYear()}`
          : '-';
        const wkInfo = validDt ? getISOWeekInfo(validDt) : null;
        const weekStr = wkInfo ? `Week ${wkInfo.weekNumber}` : '-';

        const timing = getReceivedTxTimingInfo(tx);
        if (timing.durationSeconds > 0) {
          totalDurationSec += timing.durationSeconds;
          timedRitCount += 1;
        }

        const ritInfo = resolveTransactionRitInfo(tx, allTransactions, schedules);
        const sjKg = Number(tx.suratJalanWeight || 0);
        const nettoKg = getTxReceivedKg(tx);
        const nettoTons = nettoKg / 1000;
        const poWeightKg = getPoWeightKg(tx);

        totalSjKg += sjKg;
        totalPoTargetPerRitKg += poWeightKg;

        let tolText = '-';
        if (nettoKg > 0 && poWeightKg > 0) {
          const diffKg = nettoKg - poWeightKg;
          const pct = ((diffKg / poWeightKg) * 100).toFixed(2);
          tolText = `${diffKg > 0 ? '+' : ''}${pct}%`;
        }

        const qcStr = tx.labResults?.calorieGAR
          ? `${tx.labResults.calorieGAR} kcal · TM ${Number(tx.labResults.totalMoisture).toFixed(1)}%`
          : tx.qcStatus || '-';

        return [
          String(idx + 1),
          tglStr,
          weekStr,
          timing.jamMasukLabel,
          timing.jamKeluarPdfLabel,
          timing.durationLabel,
          formatDisplayTicketNumber(tx.ticketNumber),
          `${tx.vehiclePlate}\n${tx.driverName || '-'}`,
          ritInfo.ritCategory,
          tx.suratJalanNumber || '-',
          sjKg > 0 ? formatKg(sjKg) : '-',
          nettoKg > 0 ? `${formatKg(nettoKg)} Kg\n(${formatTon(nettoTons)} T)` : '-',
          tolText,
          qcStr,
        ];
      });

    const avgDurStr =
      timedRitCount > 0
        ? ` · Rata-rata Durasi ${formatDurationCompact(Math.round(totalDurationSec / timedRitCount))}`
        : '';

    // Subtotal row per PO
    bodyRows.push([
      {
        content: `Total Diterima PO ${group.poNumber} (${group.ritCount} Ritase · Rata-rata ${formatTon(
          group.ritCount > 0 ? group.receivedTonnageTons / group.ritCount : 0
        )} Ton/Rit${avgDurStr} · Batas Toleransi ±${tolLimit}%)`,
        colSpan: 10,
        styles: { fontStyle: 'bold', fillColor: [236, 253, 245], textColor: [6, 95, 70] },
      },
      {
        content: totalSjKg > 0 ? `${formatKg(totalSjKg)} Kg` : '-',
        styles: {
          fontStyle: 'bold',
          halign: 'right',
          fillColor: [236, 253, 245],
          textColor: [6, 95, 70],
        },
      },
      {
        content: `${formatKg(group.receivedTonnageKg)} Kg\n(${formatTon(group.receivedTonnageTons)} Ton)`,
        styles: {
          fontStyle: 'bold',
          halign: 'right',
          fillColor: [236, 253, 245],
          textColor: [6, 95, 70],
        },
      },
      {
        content:
          totalPoTargetPerRitKg > 0
            ? `${group.receivedTonnageKg - totalPoTargetPerRitKg > 0 ? '+' : ''}${(
                ((group.receivedTonnageKg - totalPoTargetPerRitKg) / totalPoTargetPerRitKg) *
                100
              ).toFixed(2)}%`
            : '-',
        styles: {
          fontStyle: 'bold',
          halign: 'right',
          fillColor: [236, 253, 245],
          textColor: [6, 95, 70],
        },
      },
      {
        content:
          group.matchedPo?.status === 'CLOSED' ||
          (group.targetTonnageKg > 0 &&
            (group.remainingKg < 33000 ||
              group.realizationPct >=
                Math.max(
                  0,
                  100 -
                    (Number(group.matchedPo?.tolerancePercentage) > 0
                      ? Number(group.matchedPo?.tolerancePercentage)
                      : 5)
                )))
            ? 'PO CLOSE'
            : 'PO AKTIF',
        styles: {
          fontStyle: 'bold',
          halign: 'center',
          fillColor: [236, 253, 245],
          textColor: [6, 95, 70],
        },
      },
    ]);

    autoTable(doc, {
      startY: cursorY,
      margin: { left: marginX, right: marginX },
      head: [
        [
          'No',
          'Tgl Kedatangan',
          'Week',
          'Jam Masuk',
          'Jam Keluar',
          'Durasi Waktu',
          'No. Tiket',
          'No. Polisi / Driver',
          'Ritase',
          'No. Surat Jalan',
          'Berat SJ (Kg)',
          'Netto Pabrik',
          'Toleransi',
          'Kualitas QC',
        ],
      ],
      body: bodyRows,
      styles: {
        fontSize: 6.8,
        cellPadding: 1.5,
        textColor: [15, 23, 42],
        lineColor: [226, 232, 240],
        lineWidth: 0.2,
        valign: 'middle',
      },
      headStyles: {
        fillColor: [30, 41, 59],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 6.7,
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
      columnStyles: {
        0: { halign: 'center', cellWidth: 8 },
        1: { cellWidth: 19 },
        2: { halign: 'center', fontStyle: 'bold', cellWidth: 14.5 },
        3: { halign: 'center', cellWidth: 17 },
        4: { halign: 'center', cellWidth: 17 },
        5: { halign: 'center', fontStyle: 'bold', cellWidth: 17 },
        6: { cellWidth: 24 },
        7: { fontStyle: 'bold', cellWidth: 29 },
        8: { halign: 'center', cellWidth: 12.5 },
        9: { cellWidth: 23 },
        10: { halign: 'right', cellWidth: 18 },
        11: { halign: 'right', fontStyle: 'bold', cellWidth: 24 },
        12: { halign: 'right', cellWidth: 16 },
        13: { cellWidth: 'auto' },
      },
    });

    cursorY =
      ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY) +
      7;
  });

  // Footer with page numbering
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
      'SIMOTUBA · Sistem Monitoring Operasional Batubara · Rekap Penerimaan Per Kode PO',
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
  const fileName = singlePoNumber
    ? `SIMOTUBA_Penerimaan_PO_${safeSlug(singlePoNumber)}_${dateStamp}.pdf`
    : `SIMOTUBA_Rekap_PO_Diterima_${safeSlug(selectedSupplierLabel || 'Semua')}_${dateStamp}.pdf`;

  doc.save(fileName);
}
