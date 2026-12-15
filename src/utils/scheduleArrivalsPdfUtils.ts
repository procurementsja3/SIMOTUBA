import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ArrivalSchedule, CoalTransaction } from '../types/coal';

export type SchedulePdfExportScope =
  | 'WAIT_PROGRESS'
  | 'ON_WAY'
  | 'COMPLETED'
  | 'ALL_STATUS';

export interface SchedulePdfItem {
  schedule: ArrivalSchedule;
  effectiveStatus: 'WAIT_PROGRESS' | 'ON_WAY' | 'COMPLETED';
  statusLabel: string;
  poQuotaLabel: string;
  etaLabel: string;
  weekKey?: string;
  weekLabel?: string;
  linkedTransaction?: CoalTransaction;
}

export interface ExportSchedulePdfOptions {
  scope: SchedulePdfExportScope;
  items: SchedulePdfItem[];
  activeFilterNote?: string;
  vendorName?: string;
  poNumber?: string;
  weekKey?: string;
  weekLabel?: string;
  groupByWeek?: boolean;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

const formatKg = (val: number): string => Math.round(val).toLocaleString('id-ID');

const formatTon = (val: number, decimals = 2): string =>
  val.toLocaleString('id-ID', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

const getTxNettoKg = (tx?: CoalTransaction): number => {
  if (!tx) return 0;
  if (typeof tx.nettoWeight === 'number' && tx.nettoWeight > 0) return Math.round(tx.nettoWeight);
  if (
    typeof tx.grossWeight === 'number' &&
    typeof tx.tareWeight === 'number' &&
    tx.grossWeight > tx.tareWeight
  ) {
    return Math.round(tx.grossWeight - tx.tareWeight);
  }
  if (typeof tx.nettoTons === 'number' && tx.nettoTons > 0) return Math.round(tx.nettoTons * 1000);
  return 0;
};

const getTxNettoTon = (tx?: CoalTransaction): number => {
  if (!tx) return 0;
  if (typeof tx.nettoTons === 'number' && tx.nettoTons > 0) return tx.nettoTons;
  const kg = getTxNettoKg(tx);
  return kg > 0 ? kg / 1000 : 0;
};

const getScopeMeta = (scope: SchedulePdfExportScope) => {
  switch (scope) {
    case 'WAIT_PROGRESS':
      return {
        title: 'LAPORAN JADWAL PENGIRIMAN — STATUS WAIT PROGRESS',
        badgeLabel: 'Wait Progress',
        slug: 'Wait_Progress',
      };
    case 'ON_WAY':
      return {
        title: 'LAPORAN JADWAL PENGIRIMAN — STATUS ON PROGRESS',
        badgeLabel: 'On Progress',
        slug: 'On_Progress',
      };
    case 'COMPLETED':
      return {
        title: 'LAPORAN JADWAL PENGIRIMAN — STATUS SELESAI',
        badgeLabel: 'Selesai (Sudah Keluar)',
        slug: 'Selesai',
      };
    default:
      return {
        title: 'LAPORAN JADWAL PENGIRIMAN — WAIT PROGRESS, ON PROGRESS & SELESAI',
        badgeLabel: 'Wait Progress, On Progress & Selesai',
        slug: 'Semua_Status',
      };
  }
};

export function exportScheduleArrivalsPdf({
  scope,
  items,
  activeFilterNote,
  vendorName,
  poNumber,
  weekKey,
  weekLabel,
  groupByWeek,
}: ExportSchedulePdfOptions): void {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 12;
  const contentWidth = pageWidth - marginX * 2;
  const now = new Date();
  const printedAt = `${pad2(now.getDate())}/${pad2(now.getMonth() + 1)}/${now.getFullYear()} ${pad2(
    now.getHours()
  )}:${pad2(now.getMinutes())} WIB`;

  const meta = getScopeMeta(scope);

  const waitProgressItems = items.filter((item) => item.effectiveStatus === 'WAIT_PROGRESS');
  const onProgressItems = items.filter((item) => item.effectiveStatus === 'ON_WAY');
  const completedItems = items.filter((item) => item.effectiveStatus === 'COMPLETED');

  const totalEstKg = items.reduce((s, it) => s + (Number(it.schedule.estimatedTonnage) || 0), 0);
  const totalEstTon = totalEstKg / 1000;
  const totalTrucks = items.reduce(
    (s, it) => s + Math.max(1, Number(it.schedule.estimatedTruckCount || 1)),
    0
  );
  const totalRealizedKg = items.reduce((s, it) => s + getTxNettoKg(it.linkedTransaction), 0);
  const totalRealizedTon = items.reduce((s, it) => s + getTxNettoTon(it.linkedTransaction), 0);
  const uniqueSuppliers = new Set(
    items.map((it) => (it.schedule.supplierName || '').trim()).filter(Boolean)
  ).size;
  const uniquePos = new Set(
    items.map((it) => (it.schedule.poNumber || '').trim()).filter(Boolean)
  ).size;

  // Header Banner
  doc.setFillColor(15, 23, 42); // slate-900
  doc.rect(0, 0, pageWidth, 29, 'F');
  doc.setFillColor(245, 158, 11); // amber-500 accent bar
  doc.rect(0, 29, pageWidth, 1.5, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(251, 191, 36);
  doc.text('SIMOTUBA · SISTEM MONITORING OPERASIONAL BATUBARA', marginX, 7.6);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(255, 255, 255);
  doc.text('PT SANTOS JAYA ABADI', marginX, 13.6);

  doc.setFontSize(9.8);
  doc.setTextColor(226, 232, 240);
  const headerTitle = groupByWeek
    ? 'LAPORAN JADWAL PENGIRIMAN — REKAP PER WEEK'
    : weekLabel
      ? `LAPORAN JADWAL PENGIRIMAN — ${weekLabel.toUpperCase()}`
      : poNumber
        ? `LAPORAN JADWAL PENGIRIMAN — KODE PO ${poNumber}`
        : meta.title;
  doc.text(headerTitle, marginX, 19.6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(203, 213, 225);
  const scopeContextParts: string[] = [];
  if (poNumber) {
    scopeContextParts.push(`Kode PO: ${poNumber}`);
    scopeContextParts.push(`Status: ${meta.badgeLabel}`);
  }
  if (weekLabel) {
    scopeContextParts.push(`Periode: ${weekLabel}`);
  }
  if (vendorName) {
    scopeContextParts.push(`Vendor: ${vendorName}`);
  }
  if (activeFilterNote) {
    scopeContextParts.push(`Filter Aktif: ${activeFilterNote}`);
  }
  if (scopeContextParts.length === 0) {
    scopeContextParts.push('Cakupan: Seluruh Supplier & PO');
  }
  const filterSubtitle = `Status: ${meta.badgeLabel}  |  ${scopeContextParts.join('  |  ')}`;
  doc.text(filterSubtitle, marginX, 24.8);

  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text(`Dicetak: ${printedAt}`, pageWidth - marginX, 24.8, { align: 'right' });

  let cursorY = 35.5;

  // KPI Summary Cards (4 cards)
  const kpis = [
    {
      label: 'TOTAL JADWAL PENGIRIMAN',
      value: `${items.length} Jadwal`,
      sub:
        scope === 'ALL_STATUS'
          ? `${waitProgressItems.length} Wait · ${onProgressItems.length} On Progress · ${completedItems.length} Selesai`
          : `${uniqueSuppliers} Supplier · ${uniquePos} Nomor PO`,
    },
    {
      label: 'TOTAL ESTIMASI ARMADA',
      value: `${totalTrucks.toLocaleString('id-ID')} Armada`,
      sub: `${uniqueSuppliers} Supplier · ${uniquePos} PO Terdaftar`,
    },
    {
      label: 'TOTAL ESTIMASI MUATAN',
      value: `${formatTon(totalEstTon)} Ton`,
      sub: `${formatKg(totalEstKg)} Kg (Rencana Kirim)`,
    },
    {
      label: 'REALISASI NETTO TERCATAT',
      value: totalRealizedKg > 0 ? `${formatTon(totalRealizedTon)} Ton` : '-',
      sub:
        totalRealizedKg > 0
          ? `${formatKg(totalRealizedKg)} Kg (Timbangan Netto)`
          : 'Belum ada realisasi timbang netto',
    },
  ];

  const gap = 3.5;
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

  const ensureSpace = (neededMm: number) => {
    if (cursorY + neededMm > pageHeight - 18) {
      doc.addPage();
      cursorY = 16;
    }
  };

  const renderSectionTable = (
    sectionTitle: string,
    sectionItems: SchedulePdfItem[],
    accentRgb: [number, number, number],
    stripFillRgb: [number, number, number],
    stripTextRgb: [number, number, number]
  ) => {
    ensureSpace(24);

    const secEstKg = sectionItems.reduce(
      (s, it) => s + (Number(it.schedule.estimatedTonnage) || 0),
      0
    );
    const secEstTon = secEstKg / 1000;
    const secTrucks = sectionItems.reduce(
      (s, it) => s + Math.max(1, Number(it.schedule.estimatedTruckCount || 1)),
      0
    );
    const secRealizedKg = sectionItems.reduce(
      (s, it) => s + getTxNettoKg(it.linkedTransaction),
      0
    );
    const secRealizedTon = sectionItems.reduce(
      (s, it) => s + getTxNettoTon(it.linkedTransaction),
      0
    );

    // Section Strip Header
    doc.setFillColor(...stripFillRgb);
    doc.setDrawColor(...accentRgb);
    doc.setLineWidth(0.35);
    doc.roundedRect(marginX, cursorY, contentWidth, 7.5, 1.5, 1.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...stripTextRgb);
    doc.text(sectionTitle, marginX + 3, cursorY + 5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(15, 23, 42);
    const secRightSummary =
      secRealizedKg > 0
        ? `${sectionItems.length} Jadwal · ${secTrucks} Armada · Est. ${formatTon(secEstTon)} Ton · Realisasi ${formatTon(secRealizedTon)} Ton`
        : `${sectionItems.length} Jadwal · ${secTrucks} Armada · Estimasi ${formatKg(secEstKg)} Kg (${formatTon(secEstTon)} Ton)`;
    doc.text(secRightSummary, pageWidth - marginX - 3, cursorY + 5, { align: 'right' });

    cursorY += 9.2;

    if (sectionItems.length === 0) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text('Tidak ada data jadwal pada status ini.', marginX + 2, cursorY + 3);
      cursorY += 9;
      return;
    }

    const bodyRows: (
      | string
      | { content: string; colSpan?: number; styles?: Record<string, unknown> }
    )[][] = sectionItems.map((it, idx) => {
      const estKg = Number(it.schedule.estimatedTonnage) || 0;
      const estTon = estKg / 1000;
      const trucks = Math.max(1, Number(it.schedule.estimatedTruckCount || 1));
      const tx = it.linkedTransaction;
      const txNettoKg = getTxNettoKg(tx);
      const txNettoTon = getTxNettoTon(tx);
      const realizationCell = tx
        ? `${tx.vehiclePlate || '-'}${txNettoKg > 0 ? `\n${formatKg(txNettoKg)} Kg (${formatTon(txNettoTon)} T)` : ''}`
        : '-';

      const statusTextColor: [number, number, number] =
        it.effectiveStatus === 'COMPLETED'
          ? [6, 95, 70]
          : it.effectiveStatus === 'ON_WAY'
            ? [3, 105, 161]
            : [146, 64, 14];
      const statusFillColor: [number, number, number] =
        it.effectiveStatus === 'COMPLETED'
          ? [236, 253, 245]
          : it.effectiveStatus === 'ON_WAY'
            ? [240, 249, 255]
            : [254, 243, 199];

      return [
        String(idx + 1),
        it.schedule.id,
        `${it.schedule.poNumber} ${it.poQuotaLabel}`,
        it.etaLabel,
        it.schedule.supplierName || '-',
        `${formatKg(estKg)} Kg`,
        `${formatTon(estTon)} Ton`,
        `${trucks} Unit`,
        {
          content: it.statusLabel,
          styles: {
            fontStyle: 'bold',
            textColor: statusTextColor,
            fillColor: statusFillColor,
            halign: 'center',
          },
        },
        realizationCell,
        it.schedule.remarks || '-',
      ];
    });

    // Subtotal row
    bodyRows.push([
      {
        content: `Subtotal (${sectionItems.length} Jadwal)`,
        colSpan: 5,
        styles: { fontStyle: 'bold', fillColor: stripFillRgb, textColor: stripTextRgb },
      },
      {
        content: `${formatKg(secEstKg)} Kg`,
        styles: { fontStyle: 'bold', halign: 'right', fillColor: stripFillRgb, textColor: stripTextRgb },
      },
      {
        content: `${formatTon(secEstTon)} Ton`,
        styles: { fontStyle: 'bold', halign: 'right', fillColor: stripFillRgb, textColor: stripTextRgb },
      },
      {
        content: `${secTrucks} Unit`,
        styles: { fontStyle: 'bold', halign: 'center', fillColor: stripFillRgb, textColor: stripTextRgb },
      },
      {
        content:
          secRealizedKg > 0
            ? `Realisasi: ${formatKg(secRealizedKg)} Kg (${formatTon(secRealizedTon)} Ton)`
            : '-',
        colSpan: 3,
        styles: { fontStyle: 'bold', halign: 'left', fillColor: stripFillRgb, textColor: stripTextRgb },
      },
    ]);

    autoTable(doc, {
      startY: cursorY,
      margin: { left: marginX, right: marginX },
      head: [
        [
          'No',
          'ID Jadwal',
          'Nomor PO',
          'Tgl ETA',
          'Nama Supplier',
          'Est. Berat (Kg)',
          'Est. (Ton)',
          'Armada',
          'Status',
          'Realisasi / Nopol',
          'Keterangan',
        ],
      ],
      body: bodyRows,
      styles: {
        fontSize: 7.4,
        cellPadding: 1.9,
        textColor: [15, 23, 42],
        lineColor: [226, 232, 240],
        lineWidth: 0.2,
        valign: 'middle',
      },
      headStyles: {
        fillColor: [30, 41, 59],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 7.2,
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
      columnStyles: {
        0: { halign: 'center', cellWidth: 8 },
        1: { cellWidth: 27 },
        2: { fontStyle: 'bold', cellWidth: 26 },
        3: { halign: 'center', fontStyle: 'bold', cellWidth: 19 },
        4: { fontStyle: 'bold', cellWidth: 38 },
        5: { halign: 'right', cellWidth: 22 },
        6: { halign: 'right', fontStyle: 'bold', cellWidth: 19 },
        7: { halign: 'center', cellWidth: 14 },
        8: { halign: 'center', cellWidth: 27 },
        9: { cellWidth: 28 },
        10: { cellWidth: 'auto' },
      },
    });

    cursorY =
      ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ??
        cursorY) + 7;
  };

  const renderVendorGroupedSection = (
    sectionItems: SchedulePdfItem[],
    statusHeading: string,
    accentRgb: [number, number, number],
    stripFillRgb: [number, number, number],
    stripTextRgb: [number, number, number]
  ) => {
    if (vendorName) {
      renderSectionTable(
        `Daftar Jadwal ${statusHeading} — ${vendorName}`,
        sectionItems,
        accentRgb,
        stripFillRgb,
        stripTextRgb
      );
      return;
    }

    const vendorGroupMap = new Map<string, SchedulePdfItem[]>();
    sectionItems.forEach((it) => {
      const key = (it.schedule.supplierName || 'Vendor Tidak Diketahui').trim();
      const list = vendorGroupMap.get(key) || [];
      list.push(it);
      vendorGroupMap.set(key, list);
    });
    const sortedVendorEntries = Array.from(vendorGroupMap.entries()).sort((a, b) =>
      a[0].localeCompare(b[0], 'id-ID')
    );

    if (sortedVendorEntries.length <= 1) {
      const onlyVendor = sortedVendorEntries[0]?.[0];
      renderSectionTable(
        onlyVendor
          ? `Daftar Jadwal ${statusHeading} — ${onlyVendor}`
          : `Daftar Jadwal Pengiriman — Status ${statusHeading}`,
        sectionItems,
        accentRgb,
        stripFillRgb,
        stripTextRgb
      );
    } else {
      sortedVendorEntries.forEach(([supName, supItems], vIdx) => {
        renderSectionTable(
          `${vIdx + 1}. ${supName} — Status ${statusHeading}`,
          supItems,
          accentRgb,
          stripFillRgb,
          stripTextRgb
        );
      });
    }
  };

  if (groupByWeek) {
    const weekGroupMap = new Map<string, { weekKey: string; weekLabel: string; items: SchedulePdfItem[] }>();
    items.forEach((it) => {
      const wkKey = it.weekKey || '0000-W00';
      const wkLabel = it.weekLabel || 'Periode Lainnya';
      const existing = weekGroupMap.get(wkKey) || {
        weekKey: wkKey,
        weekLabel: wkLabel,
        items: [],
      };
      existing.items.push(it);
      weekGroupMap.set(wkKey, existing);
    });
    const sortedWeekGroups = Array.from(weekGroupMap.values()).sort((a, b) =>
      b.weekKey.localeCompare(a.weekKey)
    );
    sortedWeekGroups.forEach((wg, wIdx) => {
      const wgWait = wg.items.filter((i) => i.effectiveStatus === 'WAIT_PROGRESS').length;
      const wgOnProgress = wg.items.filter((i) => i.effectiveStatus === 'ON_WAY').length;
      const wgCompleted = wg.items.filter((i) => i.effectiveStatus === 'COMPLETED').length;
      const statusParts: string[] = [];
      if (wgWait > 0) statusParts.push(`${wgWait} Wait Progress`);
      if (wgOnProgress > 0) statusParts.push(`${wgOnProgress} On Progress`);
      if (wgCompleted > 0) statusParts.push(`${wgCompleted} Selesai`);
      const subLabel = statusParts.length > 0 ? statusParts.join(' · ') : `${wg.items.length} Jadwal`;
      renderSectionTable(
        `${wIdx + 1}. ${wg.weekLabel} (${subLabel})`,
        wg.items,
        [217, 119, 6],
        [254, 243, 199],
        [146, 64, 14]
      );
    });
  } else if (scope === 'WAIT_PROGRESS') {
    renderVendorGroupedSection(
      waitProgressItems,
      'Wait Progress',
      [217, 119, 6],
      [254, 243, 199],
      [146, 64, 14]
    );
  } else if (scope === 'ON_WAY') {
    renderVendorGroupedSection(
      onProgressItems,
      'On Progress',
      [14, 165, 233],
      [224, 242, 254],
      [7, 89, 133]
    );
  } else if (scope === 'COMPLETED') {
    renderVendorGroupedSection(
      completedItems,
      'Selesai (Sudah Keluar)',
      [16, 185, 129],
      [209, 250, 229],
      [6, 95, 70]
    );
  } else {
    const sections: Array<{
      title: string;
      items: SchedulePdfItem[];
      accentRgb: [number, number, number];
      stripFillRgb: [number, number, number];
      stripTextRgb: [number, number, number];
    }> = [];

    if (waitProgressItems.length > 0) {
      sections.push({
        title: 'Daftar Jadwal Pengiriman — Status Wait Progress',
        items: waitProgressItems,
        accentRgb: [217, 119, 6],
        stripFillRgb: [254, 243, 199],
        stripTextRgb: [146, 64, 14],
      });
    }
    if (onProgressItems.length > 0) {
      sections.push({
        title: 'Daftar Jadwal Pengiriman — Status On Progress',
        items: onProgressItems,
        accentRgb: [14, 165, 233],
        stripFillRgb: [224, 242, 254],
        stripTextRgb: [7, 89, 133],
      });
    }
    if (completedItems.length > 0) {
      sections.push({
        title: 'Daftar Jadwal Pengiriman — Status Selesai (Sudah Keluar)',
        items: completedItems,
        accentRgb: [16, 185, 129],
        stripFillRgb: [209, 250, 229],
        stripTextRgb: [6, 95, 70],
      });
    }

    if (sections.length === 0) {
      renderSectionTable(
        'Daftar Jadwal Pengiriman',
        [],
        [100, 116, 139],
        [241, 245, 249],
        [51, 65, 85]
      );
    } else {
      sections.forEach((sec, idx) => {
        const prefix = sections.length > 1 ? `${idx + 1}. ` : '';
        const suffix = weekLabel && sections.length === 1 ? ` (${weekLabel})` : '';
        renderSectionTable(
          `${prefix}${sec.title}${suffix}`,
          sec.items,
          sec.accentRgb,
          sec.stripFillRgb,
          sec.stripTextRgb
        );
      });
    }
  }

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
      'SIMOTUBA · Sistem Monitoring Operasional Batubara · Laporan Jadwal Pengiriman (Wait Progress, On Progress & Selesai)',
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
      .slice(0, 36);

  const dateStamp = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}`;
  const poPart = poNumber ? `_PO_${safeSlug(poNumber)}` : '';
  const vendorPart = vendorName ? `_${safeSlug(vendorName)}` : '';
  const weekPart = groupByWeek
    ? '_Per_Week'
    : weekKey || weekLabel
      ? `_${safeSlug(weekKey || weekLabel || '')}`
      : '';
  const fileName = `SIMOTUBA_Jadwal_Pengiriman${poPart}_${meta.slug}${weekPart}${vendorPart}_${dateStamp}.pdf`;
  doc.save(fileName);
}
