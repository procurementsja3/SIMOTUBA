import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ArrivalSchedule, CoalTransaction, PurchaseOrder } from '../types/coal';
import { formatDisplayTicketNumber } from './ticketUtils';
import { resolveTransactionRitInfo } from './ritUtils';
import { getISOWeekInfo } from './weeklySupplierPdfUtils';
import { calculateDuration, formatCheckpointDate, formatClockTime } from './timeUtils';
import { formatStockpileWithPoCalorie } from './stockpileUtils';

export interface ExportBeritaAcaraOptions {
  transaction: CoalTransaction;
  purchaseOrder?: PurchaseOrder | null;
  allTransactions?: CoalTransaction[];
  schedules?: ArrivalSchedule[];
}

const formatKg = (val?: number | null): string => {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return '0';
  return Math.round(num).toLocaleString('id-ID');
};

const formatTon = (kg?: number | null, digits = 2): string => {
  const tons = Number(kg || 0) / 1000;
  if (!Number.isFinite(tons)) return '0.00';
  return tons.toFixed(digits);
};

const formatDateTimeWib = (ts?: string | null): string => {
  if (!ts || ts === '-') return '-';
  const datePart = formatCheckpointDate(ts);
  const timePart = formatClockTime(ts);
  if (datePart === '-' && timePart === '-') return '-';
  if (datePart !== '-' && timePart !== '-') return `${datePart} ${timePart} WIB`;
  return datePart !== '-' ? datePart : `${timePart} WIB`;
};

const formatWibOnly = (ts?: string | null): string => {
  if (!ts || ts === '-') return '-';
  const timePart = formatClockTime(ts);
  return timePart && timePart !== '-' ? `${timePart} WIB` : '-';
};

export const getTxStatusLabel = (status: CoalTransaction['status']): string => {
  switch (status) {
    case 'COMPLETED':
      return 'SELESAI & KELUAR (GATE OUT)';
    case 'GATE_OUT':
      return 'MENUNGGU CHECKOUT GATE OUT';
    case 'TIMBANG_KELUAR':
      return 'PROSES TIMBANG KELUAR (TARE)';
    case 'BONGKAR':
      return 'PROSES BONGKAR DI STOCKPILE';
    case 'QC_CHECK':
      return 'PROSES SAMPLING / QC';
    case 'TIMBANG_MASUK':
      return 'TIMBANG MASUK (GROSS)';
    case 'GATE_IN':
      return 'MASUK POS SECURITY (GATE IN)';
    case 'REJECTED':
      return 'DITOLAK / RETURN';
    default:
      return String(status || '-');
  }
};

export const getTarpConditionLabel = (cond?: CoalTransaction['tarpCondition']): string => {
  switch (cond) {
    case 'BAIK_RAPAT':
      return 'BAIK & RAPAT';
    case 'RUSAK_ROBEK':
      return 'RUSAK / ROBEK';
    case 'TANPA_TERPAL':
      return 'TANPA TERPAL';
    default:
      return String(cond || '-');
  }
};

export const getToleranceEvalLabel = (status?: CoalTransaction['toleranceStatus']): string => {
  switch (status) {
    case 'WITHIN_TOLERANCE':
      return 'Dalam Toleransi';
    case 'EXCESS_SHRINKAGE':
      return 'Melebihi Batas Susut (Klaim)';
    case 'SURPLUS':
      return 'Surplus (Melebihi SJ)';
    default:
      return 'Dalam Toleransi';
  }
};

export function exportBeritaAcaraPdf({
  transaction,
  purchaseOrder,
  allTransactions = [],
  schedules = [],
}: ExportBeritaAcaraOptions): string {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 12;
  const contentWidth = pageWidth - marginX * 2;

  const displayTicket = formatDisplayTicketNumber(transaction.ticketNumber) || '-';
  const supplierName =
    purchaseOrder?.supplierName?.trim() || transaction.supplierName?.trim() || '-';
  const tolerancePct = Number(purchaseOrder?.tolerancePercentage || 5);

  const ritInfo = resolveTransactionRitInfo(
    transaction,
    allTransactions.length > 0 ? allTransactions : [transaction],
    schedules
  );

  const arrivalRaw = transaction.gateInTime || transaction.suratJalanDate || transaction.createdAt;
  const arrivalDateObj = arrivalRaw ? new Date(arrivalRaw) : null;
  const validArrivalDate =
    arrivalDateObj && !Number.isNaN(arrivalDateObj.getTime()) ? arrivalDateObj : null;
  const weekInfo = validArrivalDate ? getISOWeekInfo(validArrivalDate) : null;
  const arrivalDateStr = formatCheckpointDate(arrivalRaw);

  const grossKg = Number(transaction.grossWeight || 0);
  const tareKg = Number(transaction.tareWeight || 0);
  const sjKg = Number(transaction.suratJalanWeight || 0);
  const nettoKg =
    Number(transaction.nettoWeight || 0) > 0
      ? Number(transaction.nettoWeight)
      : grossKg > tareKg && tareKg > 0
        ? grossKg - tareKg
        : Math.round(Number(transaction.nettoTons || 0) * 1000);
  const nettoTons =
    Number(transaction.nettoTons || 0) > 0 ? Number(transaction.nettoTons) : nettoKg / 1000;
  const diffKg =
    typeof transaction.weightDifference === 'number' && Number.isFinite(transaction.weightDifference)
      ? transaction.weightDifference
      : nettoKg - sjKg;
  const shrinkPct =
    typeof transaction.shrinkagePercentage === 'number' &&
    Number.isFinite(transaction.shrinkagePercentage)
      ? transaction.shrinkagePercentage
      : sjKg > 0
        ? (diffKg / sjKg) * 100
        : 0;
  const claimKg = Number(transaction.claimPenaltyKg || 0);

  const stockpileAlloc = formatStockpileWithPoCalorie(
    transaction.unloadingStockpile ||
      transaction.assignedStockpile ||
      purchaseOrder?.destinationStockpile,
    purchaseOrder?.specs?.calorieMin
  );

  const durationInfo = calculateDuration(transaction.gateInTime, transaction.gateOutTime);
  const printedAt = new Date().toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }) + ' WIB';

  // ==================== HEADER KOP SURAT PERMANEN (NAVY & AMBER ENTERPRISE) ====================
  doc.setFillColor(15, 23, 42); // slate-900
  doc.rect(0, 0, pageWidth, 28.5, 'F');
  doc.setFillColor(245, 158, 11); // amber-500 accent strip
  doc.rect(0, 28.5, pageWidth, 1.3, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  doc.setTextColor(251, 191, 36);
  doc.text('SIMOTUBA · SISTEM MONITORING OPERASIONAL BATUBARA', marginX, 7.6);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(255, 255, 255);
  doc.text('PT SANTOS JAYA ABADI', marginX, 13.6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(203, 213, 225);
  doc.text('DIVISI LOGISTIK, JEMBATAN TIMBANG & PENGENDALIAN OPERASIONAL BATUBARA', marginX, 18.8);
  doc.text(
    `Supplier: ${supplierName}${purchaseOrder?.supplierCode ? ` (${purchaseOrder.supplierCode.toUpperCase()})` : ''}`,
    marginX,
    24.0
  );

  // Right Document Ticket Box inside Header
  doc.setFillColor(30, 41, 59);
  doc.setDrawColor(245, 158, 11);
  doc.setLineWidth(0.4);
  doc.roundedRect(pageWidth - marginX - 56, 4.6, 56, 19.2, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.setTextColor(252, 211, 77);
  doc.text('NO. TIKET BERITA ACARA', pageWidth - marginX - 28, 9.0, { align: 'center' });

  doc.setFontSize(10.5);
  doc.setTextColor(255, 255, 255);
  doc.text(displayTicket, pageWidth - marginX - 28, 14.8, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(203, 213, 225);
  doc.text(`Antrean: ${transaction.queueNumber || '-'}`, pageWidth - marginX - 28, 20.1, {
    align: 'center',
  });

  // ==================== DOCUMENT TITLE & STATUS STRIP ====================
  let cursorY = 34.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('DOKUMEN BERITA ACARA PENERIMAAN & PENIMBANGAN BATUBARA (IN - OUT)', pageWidth / 2, cursorY, {
    align: 'center',
  });

  cursorY += 4.2;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.roundedRect(marginX, cursorY, contentWidth, 8.2, 1.2, 1.2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  doc.setTextColor(51, 65, 85);
  const metaLeft = `PO: ${transaction.poNumber || '-'}   ·   Tgl Masuk: ${arrivalDateStr}${weekInfo ? ` (Week ${weekInfo.weekNumber})` : ''}   ·   ${ritInfo.ritCategory}`;
  doc.text(metaLeft, marginX + 3, cursorY + 5.2);

  doc.setTextColor(6, 95, 70);
  doc.text(`STATUS: ${getTxStatusLabel(transaction.status)}`, pageWidth - marginX - 3, cursorY + 5.2, {
    align: 'right',
  });

  cursorY += 12.2;

  // ==================== SECTION A: IDENTITAS ARMADA, PO & SURAT JALAN ====================
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('A. IDENTITAS ARMADA, PENGEMUDI & DOKUMEN PENGIRIMAN', marginX, cursorY);
  cursorY += 2;

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.4,
      cellPadding: 1.8,
      textColor: [15, 23, 42],
      lineColor: [203, 213, 225],
      lineWidth: 0.25,
    },
    columnStyles: {
      0: { cellWidth: 34, fillColor: [248, 250, 252], fontStyle: 'bold', textColor: [71, 85, 105] },
      1: { cellWidth: (contentWidth - 68) / 2 },
      2: { cellWidth: 34, fillColor: [248, 250, 252], fontStyle: 'bold', textColor: [71, 85, 105] },
      3: { cellWidth: (contentWidth - 68) / 2 },
    },
    body: [
      [
        'Nomor Polisi (Plat)',
        transaction.vehiclePlate || '-',
        'Nomor Purchase Order',
        `${transaction.poNumber || '-'}${purchaseOrder?.contractDate ? ` (Tgl ${purchaseOrder.contractDate})` : ''}`,
      ],
      [
        'Nama Pengemudi',
        transaction.driverName || '-',
        'Supplier / Tambang',
        supplierName,
      ],
      [
        'No. HP / ID Driver',
        `${transaction.driverPhone || '-'} / ${transaction.driverIdNumber || '-'}`,
        'No. & Tgl Surat Jalan',
        `${transaction.suratJalanNumber || '-'} (${transaction.suratJalanDate || '-'})`,
      ],
      [
        'Perusahaan Angkutan',
        transaction.transporterName || '-',
        'Kategori Ritase',
        `${ritInfo.ritCategory}${ritInfo.ritRemarks ? ` · ${ritInfo.ritRemarks}` : ''}`,
      ],
      [
        'Kondisi Terpal & Segel',
        `${getTarpConditionLabel(transaction.tarpCondition)} · Segel: ${transaction.sealNumber || '-'}`,
        'Stockpile Alokasi / Kalori',
        stockpileAlloc,
      ],
    ],
  });

  cursorY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || cursorY) + 5;

  // ==================== SECTION B: DATA PENIMBANGAN JEMBATAN TIMBANG ====================
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('B. DATA PENIMBANGAN JEMBATAN TIMBANG & REKONSILIASI TONASE', marginX, cursorY);
  cursorY += 2;

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.4,
      cellPadding: 1.9,
      textColor: [15, 23, 42],
      lineColor: [203, 213, 225],
      lineWidth: 0.25,
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [30, 41, 59],
      fontStyle: 'bold',
      fontSize: 7.3,
    },
    columnStyles: {
      0: { cellWidth: 48, fontStyle: 'bold' },
      1: { cellWidth: 39 },
      2: { cellWidth: 38 },
      3: { cellWidth: 30, halign: 'right', fontStyle: 'bold' },
      4: { cellWidth: contentWidth - 155, halign: 'right', fontStyle: 'bold' },
    },
    head: [['Kategori Penimbangan', 'Waktu & Tanggal', 'Pos / Operator', 'Berat (KG)', 'Tonase (TON)']],
    body: [
      [
        '1. Berat Surat Jalan Asal (SJ)',
        transaction.suratJalanDate || '-',
        transaction.suratJalanVerified ? 'Dokumen Tambang (Terverifikasi)' : 'Dokumen Muat Tambang',
        `${formatKg(sjKg)} kg`,
        `${formatTon(sjKg)} T`,
      ],
      [
        '2. Timbang Masuk (GROSS / Isi)',
        formatDateTimeWib(transaction.weighInTime),
        transaction.weighInOperator || '-',
        `${formatKg(grossKg)} kg`,
        `${formatTon(grossKg)} T`,
      ],
      [
        '3. Timbang Keluar (TARE / Kosong)',
        formatDateTimeWib(transaction.weighOutTime),
        transaction.weighOutOperator || '-',
        `${formatKg(tareKg)} kg`,
        `${formatTon(tareKg)} T`,
      ],
      [
        {
          content: 'NETTO AKTUAL PABRIK (GROSS - TARE)',
          styles: { fillColor: [236, 253, 245], textColor: [6, 95, 70], fontStyle: 'bold' },
        },
        {
          content: 'Hasil timbangan bersih yang diakui penerimaan pabrik',
          colSpan: 2,
          styles: { fillColor: [236, 253, 245], textColor: [51, 65, 85], fontStyle: 'normal' },
        },
        {
          content: `${formatKg(nettoKg)} kg`,
          styles: { fillColor: [236, 253, 245], textColor: [6, 95, 70], fontStyle: 'bold', halign: 'right' },
        },
        {
          content: `${nettoTons.toFixed(2)} T`,
          styles: { fillColor: [236, 253, 245], textColor: [6, 95, 70], fontStyle: 'bold', halign: 'right' },
        },
      ],
      [
        {
          content: 'Selisih Susut (Netto vs SJ)',
          styles: { fillColor: [248, 250, 252], fontStyle: 'bold' },
        },
        {
          content: `Toleransi PO: +/-${tolerancePct}% · Evaluasi: ${getToleranceEvalLabel(transaction.toleranceStatus)}${claimKg > 0 ? ` · Klaim: ${formatKg(claimKg)} kg` : ''}`,
          colSpan: 2,
          styles: { fillColor: [248, 250, 252], fontStyle: 'normal', fontSize: 7 },
        },
        {
          content: `${diffKg > 0 ? '+' : ''}${formatKg(diffKg)} kg`,
          styles: { fillColor: [248, 250, 252], fontStyle: 'bold', halign: 'right' },
        },
        {
          content: `${shrinkPct > 0 ? '+' : ''}${shrinkPct.toFixed(2)}%`,
          styles: { fillColor: [248, 250, 252], fontStyle: 'bold', halign: 'right' },
        },
      ],
    ],
  });

  cursorY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || cursorY) + 5;

  // ==================== SECTION C: KRONOLOGI OPERASIONAL IN - OUT ====================
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('C. KRONOLOGI OPERASIONAL MASUK, BONGKAR & KELUAR (IN - OUT)', marginX, cursorY);
  cursorY += 2;

  const unloadingRange =
    transaction.unloadingStartTime || transaction.unloadingEndTime
      ? `${formatWibOnly(transaction.unloadingStartTime)} - ${formatWibOnly(transaction.unloadingEndTime)}`
      : '-';
  const unloadingDate = formatCheckpointDate(
    transaction.unloadingEndTime || transaction.unloadingStartTime
  );

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.2,
      cellPadding: 1.7,
      textColor: [15, 23, 42],
      lineColor: [203, 213, 225],
      lineWidth: 0.25,
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [30, 41, 59],
      fontStyle: 'bold',
      fontSize: 7.2,
    },
    columnStyles: {
      0: { cellWidth: 46, fontStyle: 'bold' },
      1: { cellWidth: 38 },
      2: { cellWidth: 34 },
      3: { cellWidth: contentWidth - 118 },
    },
    head: [['Tahapan Operasional', 'Tanggal & Jam (WIB)', 'Petugas / PIC', 'Detail & Catatan Operasional']],
    body: [
      [
        '1. Pos Security Masuk (Gate In)',
        formatDateTimeWib(transaction.gateInTime),
        transaction.securityOfficer || '-',
        transaction.securityNotes?.trim() || 'Armada tiba, verifikasi identitas & Surat Jalan',
      ],
      [
        '2. Jembatan Timbang Masuk',
        formatDateTimeWib(transaction.weighInTime),
        transaction.weighInOperator || '-',
        transaction.weighInNotes?.trim() ||
          `Timbang Masuk · Gross ${formatKg(grossKg)} kg`,
      ],
      [
        '3. Pembongkaran (Unloading)',
        unloadingDate !== '-' ? `${unloadingDate} ${unloadingRange}` : unloadingRange,
        transaction.unloadingChecker || '-',
        [
          `Lokasi: ${stockpileAlloc}`,
          transaction.cleanDumpVerified !== undefined
            ? `Bak Bersih: ${transaction.cleanDumpVerified ? 'Ya' : 'Belum'}`
            : '',
          transaction.unloadingNotes?.trim() || '',
        ]
          .filter(Boolean)
          .join(' · '),
      ],
      [
        '4. Jembatan Timbang Keluar',
        formatDateTimeWib(transaction.weighOutTime),
        transaction.weighOutOperator || '-',
        transaction.weighOutNotes?.trim() ||
          `Timbang Keluar · Tare ${formatKg(tareKg)} kg · Netto ${formatKg(nettoKg)} kg`,
      ],
      [
        '5. Pos Security Keluar (Gate Out)',
        transaction.gateOutTime ? formatDateTimeWib(transaction.gateOutTime) : 'Masih di Dalam Area Pabrik',
        transaction.gateOutOfficer || transaction.securityOfficer || '-',
        transaction.gateOutNotes?.trim() ||
          (transaction.status === 'COMPLETED'
            ? 'Penyelesaian armada & checkout gerbang selesai'
            : 'Menunggu penyelesaian checkout gerbang keluar'),
      ],
    ],
  });

  cursorY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || cursorY) + 3.5;

  // Duration Turnaround Box
  doc.setFillColor(254, 243, 199);
  doc.setDrawColor(245, 158, 11);
  doc.setLineWidth(0.3);
  doc.roundedRect(marginX, cursorY, contentWidth, 9.5, 1.2, 1.2, 'FD');

  const colW = contentWidth / 3;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.6);
  doc.setTextColor(120, 53, 15);
  doc.text('Waktu Masuk Gerbang (Gate In):', marginX + 3, cursorY + 3.6);
  doc.text('Waktu Keluar Gerbang (Gate Out):', marginX + colW + 3, cursorY + 3.6);
  doc.text('Total Durasi Operasional (In - Out):', marginX + colW * 2 + 3, cursorY + 3.6);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(15, 23, 42);
  doc.text(formatDateTimeWib(transaction.gateInTime), marginX + 3, cursorY + 7.6);
  doc.text(
    transaction.gateOutTime ? formatDateTimeWib(transaction.gateOutTime) : 'Masih di Dalam',
    marginX + colW + 3,
    cursorY + 7.6
  );
  doc.setTextColor(146, 64, 14);
  doc.text(durationInfo.text || '-', marginX + colW * 2 + 3, cursorY + 7.6);

  cursorY += 13.5;

  // ==================== SECTION D: PERNYATAAN & PENGESAHAN ====================
  if (cursorY + 42 > pageHeight - 10) {
    doc.addPage();
    cursorY = 14;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.3);
  doc.setTextColor(51, 65, 85);
  const statement =
    'Demikian Berita Acara In Out penerimaan dan penimbangan batubara ini dibuat dengan sebenar-benarnya berdasarkan data penimbangan aktual jembatan timbang pabrik dan pemeriksaan operasional lapangan untuk dipergunakan sebagaimana mestinya.';
  const wrappedStmt = doc.splitTextToSize(statement, contentWidth);
  doc.text(wrappedStmt, marginX, cursorY);
  cursorY += wrappedStmt.length * 3.4 + 4;

  const sigBoxW = contentWidth / 4;
  const signatures = [
    {
      role: 'Pengemudi / Driver',
      name: transaction.driverName || '-',
      sub: transaction.transporterName || 'Transporter',
    },
    {
      role: 'Petugas Keamanan (Pos)',
      name: transaction.gateOutOfficer || transaction.securityOfficer || 'Petugas Security',
      sub: 'Gate In / Gate Out',
    },
    {
      role: 'Operator Timbangan',
      name: transaction.weighOutOperator || transaction.weighInOperator || 'Operator JT',
      sub: 'Jembatan Timbang',
    },
    {
      role: 'Checker / Penerimaan',
      name: transaction.unloadingChecker || transaction.qcInspector || 'Petugas Stockpile',
      sub: 'Stockpile & Penerimaan',
    },
  ];

  signatures.forEach((sig, idx) => {
    const cx = marginX + sigBoxW * idx + sigBoxW / 2;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(71, 85, 105);
    doc.text(sig.role, cx, cursorY, { align: 'center' });

    const lineY = cursorY + 18;
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.3);
    doc.line(marginX + sigBoxW * idx + 4, lineY, marginX + sigBoxW * (idx + 1) - 4, lineY);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(15, 23, 42);
    doc.text(`( ${sig.name} )`, cx, lineY + 3.8, { align: 'center', maxWidth: sigBoxW - 6 });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text(sig.sub, cx, lineY + 7.4, { align: 'center', maxWidth: sigBoxW - 6 });
  });

  // Footer
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Dicetak otomatis melalui SIMOTUBA · Sistem Monitoring Operasional Batubara · ${printedAt}`,
    pageWidth / 2,
    pageHeight - 6,
    { align: 'center' }
  );

  const safeTicket = displayTicket.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safePlate = (transaction.vehiclePlate || 'ARMADA').replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileName = `Berita_Acara_In_Out_${safeTicket}_${safePlate}.pdf`;
  doc.save(fileName);
  return fileName;
}
