import React, { useEffect, useState } from 'react';
import { Printer, X, FileDown, CheckCircle2 } from 'lucide-react';
import { ArrivalSchedule, CoalTransaction, PurchaseOrder } from '../types/coal';
import { calculateDuration, formatCheckpointDate, formatClockTime } from '../utils/timeUtils';
import { formatDisplayTicketNumber } from '../utils/ticketUtils';
import { resolveTransactionRitInfo } from '../utils/ritUtils';
import { getISOWeekInfo } from '../utils/weeklySupplierPdfUtils';
import { formatStockpileWithPoCalorie } from '../utils/stockpileUtils';
import {
  exportBeritaAcaraPdf,
  getTarpConditionLabel,
  getToleranceEvalLabel,
  getTxStatusLabel,
} from '../utils/beritaAcaraPdfUtils';

interface PrintableTicketModalProps {
  transaction: CoalTransaction | null;
  purchaseOrder?: PurchaseOrder | null;
  allTransactions?: CoalTransaction[];
  schedules?: ArrivalSchedule[];
  onClose: () => void;
}

const formatDateTimeWib = (ts?: string | null): string => {
  if (!ts || ts === '-') return '-';
  const d = formatCheckpointDate(ts);
  const t = formatClockTime(ts);
  if (d === '-' && t === '-') return '-';
  if (d !== '-' && t !== '-') return `${d} ${t} WIB`;
  return d !== '-' ? d : `${t} WIB`;
};

const formatWibOnly = (ts?: string | null): string => {
  if (!ts || ts === '-') return '-';
  const t = formatClockTime(ts);
  return t && t !== '-' ? `${t} WIB` : '-';
};

export const PrintableTicketModal: React.FC<PrintableTicketModalProps> = ({
  transaction,
  purchaseOrder,
  allTransactions = [],
  schedules = [],
  onClose,
}) => {
  const [pdfSavedLabel, setPdfSavedLabel] = useState<string | null>(null);

  useEffect(() => {
    document.body.classList.add('printing-ticket-open');
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.classList.remove('printing-ticket-open');
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  if (!transaction) return null;

  const handleDownloadPdf = () => {
    const fileName = exportBeritaAcaraPdf({
      transaction,
      purchaseOrder,
      allTransactions,
      schedules,
    });
    setPdfSavedLabel(fileName);
    setTimeout(() => setPdfSavedLabel(null), 2600);
  };

  const handlePrint = () => {
    window.print();
  };

  const tolerancePct = Number(purchaseOrder?.tolerancePercentage || 5);
  const displayTicketNumber = formatDisplayTicketNumber(transaction.ticketNumber) || '-';
  const supplierDisplayName =
    purchaseOrder?.supplierName?.trim() ||
    transaction.supplierName?.trim() ||
    '-';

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

  const unloadingRange =
    transaction.unloadingStartTime || transaction.unloadingEndTime
      ? `${formatWibOnly(transaction.unloadingStartTime)} - ${formatWibOnly(transaction.unloadingEndTime)}`
      : '-';
  const unloadingDate = formatCheckpointDate(
    transaction.unloadingEndTime || transaction.unloadingStartTime
  );

  const durationInfo = calculateDuration(transaction.gateInTime, transaction.gateOutTime);

  return (
    <div
      data-printable-ticket-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto print:static print:inset-auto print:block print:bg-white print:backdrop-blur-none print:p-0 print:overflow-visible"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="relative bg-slate-900 border border-slate-800 rounded-2xl max-w-4xl w-full max-h-[94vh] flex flex-col shadow-2xl my-auto overflow-hidden text-slate-200 print:static print:max-w-none print:max-h-none print:h-auto print:overflow-visible print:shadow-none print:border-none print:rounded-none print:bg-white"
        role="dialog"
        aria-modal="true"
        aria-label="Dokumen Berita Acara In Out"
      >
        {/* Sticky Top Header Controls (Hidden in print) */}
        <div className="shrink-0 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 p-3.5 sm:p-4 border-b border-slate-800 bg-slate-900/98 backdrop-blur-md z-10 print:hidden">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold text-white">Dokumen Berita Acara In Out</span>
            <span className="font-mono-num text-xs bg-slate-800 text-amber-400 px-2 py-0.5 rounded border border-slate-700">
              {displayTicketNumber}
            </span>
            {pdfSavedLabel && (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-300 px-2 py-0.5 rounded">
                <CheckCircle2 className="w-3.5 h-3.5" />
                PDF berhasil diunduh
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-3.5 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs rounded-lg transition-colors shadow-sm cursor-pointer"
            >
              <FileDown className="w-4 h-4" />
              <span>Cetak / Download PDF</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white font-bold text-xs rounded-lg border border-slate-700 transition-colors cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Print Halaman</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex items-center gap-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white rounded-lg text-xs font-bold border border-slate-700 transition-colors cursor-pointer shrink-0"
              title="Tutup Dokumen Berita Acara In Out (Esc)"
            >
              <X className="w-4 h-4 text-rose-400" />
              <span>Tutup</span>
            </button>
          </div>
        </div>

        {/* Scrollable Printable Ticket Document Body */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-6 bg-slate-950/70 print:p-0 print:overflow-visible print:bg-white">
          <div
            id="printable-ticket"
            className="bg-white text-slate-900 rounded-xl p-4 sm:p-7 font-sans border border-slate-200 shadow-sm print:shadow-none print:border-none print:p-0 print:rounded-none"
          >
            {/* Header Kop Surat Permanen */}
            <div className="border-b-4 border-double border-slate-900 pb-3.5 mb-3.5">
              <div className="flex flex-col sm:flex-row justify-between items-start gap-3">
                <div>
                  <div className="text-[10px] font-bold tracking-widest uppercase text-amber-800">
                    SIMOTUBA · SISTEM MONITORING OPERASIONAL BATUBARA
                  </div>
                  <h1 className="text-xl font-black tracking-wide text-slate-900 uppercase mt-0.5 leading-tight">
                    PT SANTOS JAYA ABADI
                  </h1>
                  <p className="text-[11px] text-slate-700 font-semibold tracking-wide uppercase mt-0.5">
                    DIVISI LOGISTIK, JEMBATAN TIMBANG &amp; PENGENDALIAN OPERASIONAL BATUBARA
                  </p>
                  <p className="text-[10.5px] text-slate-600 font-mono mt-1">
                    No. PO: <strong>{purchaseOrder?.poNumber || transaction.poNumber || '-'}</strong>
                    {purchaseOrder?.supplierCode ? ` · Kode Supplier: ${purchaseOrder.supplierCode.toUpperCase()}` : ''}
                    {purchaseOrder?.contractDate ? ` · Tgl Kontrak: ${purchaseOrder.contractDate}` : ''}
                  </p>
                </div>

                <div className="text-right shrink-0 self-stretch sm:self-auto flex flex-col items-start sm:items-end justify-between">
                  <div className="inline-block border-2 border-slate-900 px-3 py-1.5 text-center bg-slate-50 rounded-xs">
                    <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-700">
                      BERITA ACARA IN OUT
                    </div>
                    <div className="text-sm font-mono font-black text-slate-900">
                      {displayTicketNumber}
                    </div>
                  </div>
                  <div className="text-[10px] text-slate-600 mt-1.5 font-mono">
                    Antrean: <strong>{transaction.queueNumber || '-'}</strong>
                  </div>
                </div>
              </div>
            </div>

            {/* Subheader Document Title + Metadata Strip */}
            <div className="text-center mb-3">
              <h2 className="text-sm font-extrabold text-slate-900 uppercase tracking-wider">
                DOKUMEN BERITA ACARA PENERIMAAN &amp; PENIMBANGAN BATUBARA (IN - OUT)
              </h2>
            </div>

            <div className="mb-4 px-3 py-2 rounded-lg bg-slate-50 border border-slate-300 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="font-mono text-slate-700">
                Tgl Kedatangan: <strong className="text-slate-900">{arrivalDateStr}</strong>
                {weekInfo ? (
                  <>
                    {' · '}
                    <strong className="text-slate-900">Week {weekInfo.weekNumber}</strong>
                  </>
                ) : null}
                {' · '}
                <strong className="text-amber-900">{ritInfo.ritCategory}</strong>
              </div>
              <div className="font-bold text-emerald-800 uppercase text-[10.5px]">
                Status: {getTxStatusLabel(transaction.status)}
              </div>
            </div>

            {/* Section A: Identitas Armada, Pengemudi & Dokumen Pengiriman */}
            <div className="mb-4">
              <h3 className="text-xs font-bold text-slate-900 uppercase mb-2">
                A. IDENTITAS ARMADA, PENGEMUDI &amp; DOKUMEN PENGIRIMAN
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="rounded-lg border border-slate-300 p-2.5 bg-white">
                  <table className="w-full text-left">
                    <tbody className="divide-y divide-slate-100">
                      <tr>
                        <td className="text-slate-500 py-1 w-36">Nomor Polisi (Plat)</td>
                        <td className="font-bold font-mono text-slate-900 py-1">
                          {transaction.vehiclePlate || '-'}
                        </td>
                      </tr>
                      <tr>
                        <td className="text-slate-500 py-1">Nama Pengemudi</td>
                        <td className="font-semibold text-slate-900 py-1">
                          {transaction.driverName || '-'}
                        </td>
                      </tr>
                      <tr>
                        <td className="text-slate-500 py-1">No. HP / ID Driver</td>
                        <td className="font-mono text-slate-800 py-1">
                          {transaction.driverPhone || '-'} / {transaction.driverIdNumber || '-'}
                        </td>
                      </tr>
                      <tr>
                        <td className="text-slate-500 py-1">Perusahaan Angkutan</td>
                        <td className="text-slate-800 py-1">{transaction.transporterName || '-'}</td>
                      </tr>
                      <tr>
                        <td className="text-slate-500 py-1">Terpal &amp; Segel</td>
                        <td className="font-mono text-slate-800 py-1">
                          {getTarpConditionLabel(transaction.tarpCondition)} · Segel:{' '}
                          {transaction.sealNumber || '-'}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="rounded-lg border border-slate-300 p-2.5 bg-white">
                  <table className="w-full text-left">
                    <tbody className="divide-y divide-slate-100">
                      <tr>
                        <td className="text-slate-500 py-1 w-44">Nomor Purchase Order</td>
                        <td className="font-bold font-mono text-slate-900 py-1">
                          {transaction.poNumber || '-'}
                        </td>
                      </tr>
                      <tr>
                        <td className="text-slate-500 py-1">Supplier / Tambang</td>
                        <td className="font-semibold text-slate-900 py-1">{supplierDisplayName}</td>
                      </tr>
                      <tr>
                        <td className="text-slate-500 py-1">No. Surat Jalan (SJ)</td>
                        <td className="font-mono text-slate-800 py-1">
                          {transaction.suratJalanNumber || '-'}
                        </td>
                      </tr>
                      <tr>
                        <td className="text-slate-500 py-1">Tgl Surat Jalan</td>
                        <td className="font-mono text-slate-800 py-1">
                          {transaction.suratJalanDate || '-'}
                        </td>
                      </tr>
                      <tr>
                        <td className="text-slate-500 py-1">Stockpile Alokasi / Kalori</td>
                        <td className="font-semibold text-slate-900 py-1">{stockpileAlloc}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Section B: Data Penimbangan Jembatan Timbang */}
            <div className="mb-4">
              <h3 className="text-xs font-bold text-slate-900 uppercase mb-2">
                B. DATA PENIMBANGAN JEMBATAN TIMBANG &amp; REKONSILIASI TONASE
              </h3>

              <div className="overflow-x-auto print:overflow-visible">
                <table className="w-full min-w-[540px] sm:min-w-0 text-xs border border-slate-300">
                  <thead className="bg-slate-100 text-slate-700 font-semibold border-b border-slate-300">
                    <tr>
                      <th className="py-2 px-3 text-left">Kategori Penimbangan</th>
                      <th className="py-2 px-3 text-left">Waktu &amp; Tanggal</th>
                      <th className="py-2 px-3 text-left">Pos / Operator</th>
                      <th className="py-2 px-3 text-right">Berat (KG)</th>
                      <th className="py-2 px-3 text-right">Tonase (TON)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    <tr>
                      <td className="py-1.5 px-3 font-medium text-slate-700">
                        1. Berat Surat Jalan Asal (SJ)
                      </td>
                      <td className="py-1.5 px-3 text-slate-600 font-mono">
                        {transaction.suratJalanDate || '-'}
                      </td>
                      <td className="py-1.5 px-3 text-slate-600">Dokumen Muat Tambang</td>
                      <td className="py-1.5 px-3 text-right font-mono font-semibold">
                        {Math.round(sjKg).toLocaleString('id-ID')} kg
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono font-semibold">
                        {(sjKg / 1000).toFixed(2)} T
                      </td>
                    </tr>
                    <tr>
                      <td className="py-1.5 px-3 font-medium text-slate-700">
                        2. Timbang Masuk (GROSS / Isi)
                      </td>
                      <td className="py-1.5 px-3 text-slate-600 font-mono">
                        {formatDateTimeWib(transaction.weighInTime)}
                      </td>
                      <td className="py-1.5 px-3 text-slate-600">
                        {transaction.weighInOperator || '-'}
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono font-semibold">
                        {Math.round(grossKg).toLocaleString('id-ID')} kg
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono font-semibold">
                        {(grossKg / 1000).toFixed(2)} T
                      </td>
                    </tr>
                    <tr>
                      <td className="py-1.5 px-3 font-medium text-slate-700">
                        3. Timbang Keluar (TARE / Kosong)
                      </td>
                      <td className="py-1.5 px-3 text-slate-600 font-mono">
                        {formatDateTimeWib(transaction.weighOutTime)}
                      </td>
                      <td className="py-1.5 px-3 text-slate-600">
                        {transaction.weighOutOperator || '-'}
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono font-semibold">
                        {Math.round(tareKg).toLocaleString('id-ID')} kg
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono font-semibold">
                        {(tareKg / 1000).toFixed(2)} T
                      </td>
                    </tr>
                    <tr className="bg-emerald-50/70 font-bold border-t-2 border-slate-300">
                      <td className="py-2 px-3 text-slate-900 uppercase">
                        NETTO AKTUAL PABRIK (GROSS - TARE)
                      </td>
                      <td colSpan={2} className="py-2 px-3 text-slate-600 font-normal">
                        Hasil timbangan bersih yang diakui penerimaan pabrik
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-emerald-800 text-sm">
                        {Math.round(nettoKg).toLocaleString('id-ID')} kg
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-emerald-800 text-sm">
                        {nettoTons.toFixed(2)} T
                      </td>
                    </tr>
                    <tr className="bg-slate-100 font-semibold text-slate-800">
                      <td className="py-1.5 px-3">Selisih Susut (Netto vs SJ)</td>
                      <td colSpan={2} className="py-1.5 px-3 text-[11px] text-slate-600">
                        Batas toleransi kontrak: ±{tolerancePct}% · Evaluasi:{' '}
                        {getToleranceEvalLabel(transaction.toleranceStatus)}
                        {claimKg > 0 ? ` · Klaim Susut: ${Math.round(claimKg).toLocaleString('id-ID')} kg` : ''}
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono">
                        {diffKg > 0 ? '+' : ''}
                        {Math.round(diffKg).toLocaleString('id-ID')} kg
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono">
                        {shrinkPct > 0 ? '+' : ''}
                        {shrinkPct.toFixed(2)}%
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* Section C: Kronologi Operasional In - Out */}
            <div className="mb-4">
              <h3 className="text-xs font-bold text-slate-900 uppercase mb-2">
                C. KRONOLOGI OPERASIONAL MASUK, BONGKAR &amp; KELUAR (IN - OUT)
              </h3>
              <div className="overflow-x-auto print:overflow-visible">
                <table className="w-full min-w-[540px] sm:min-w-0 text-xs border border-slate-300">
                  <thead className="bg-slate-100 text-slate-700 font-semibold border-b border-slate-300">
                    <tr>
                      <th className="py-1.5 px-3 text-left">Tahapan Operasional</th>
                      <th className="py-1.5 px-3 text-left">Tanggal &amp; Jam (WIB)</th>
                      <th className="py-1.5 px-3 text-left">Petugas / PIC</th>
                      <th className="py-1.5 px-3 text-left">Detail &amp; Catatan Lapangan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    <tr>
                      <td className="py-1.5 px-3 font-medium text-slate-800">
                        1. Pos Security Masuk (Gate In)
                      </td>
                      <td className="py-1.5 px-3 font-mono text-slate-700">
                        {formatDateTimeWib(transaction.gateInTime)}
                      </td>
                      <td className="py-1.5 px-3 text-slate-700">
                        {transaction.securityOfficer || '-'}
                      </td>
                      <td className="py-1.5 px-3 text-slate-600">
                        {transaction.securityNotes?.trim() ||
                          'Armada masuk & verifikasi Surat Jalan'}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-1.5 px-3 font-medium text-slate-800">
                        2. Jembatan Timbang Masuk
                      </td>
                      <td className="py-1.5 px-3 font-mono text-slate-700">
                        {formatDateTimeWib(transaction.weighInTime)}
                      </td>
                      <td className="py-1.5 px-3 text-slate-700">
                        {transaction.weighInOperator || '-'}
                      </td>
                      <td className="py-1.5 px-3 text-slate-600">
                        {transaction.weighInNotes?.trim() ||
                          `Timbang Masuk · Gross ${Math.round(grossKg).toLocaleString('id-ID')} kg`}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-1.5 px-3 font-medium text-slate-800">
                        3. Pembongkaran (Unloading)
                      </td>
                      <td className="py-1.5 px-3 font-mono text-slate-700">
                        {unloadingDate !== '-' ? `${unloadingDate} ${unloadingRange}` : unloadingRange}
                      </td>
                      <td className="py-1.5 px-3 text-slate-700">
                        {transaction.unloadingChecker || '-'}
                      </td>
                      <td className="py-1.5 px-3 text-slate-600">
                        {[
                          `Lokasi: ${stockpileAlloc}`,
                          transaction.cleanDumpVerified !== undefined
                            ? `Bak Bersih: ${transaction.cleanDumpVerified ? 'Ya' : 'Belum'}`
                            : '',
                          transaction.unloadingNotes?.trim() || '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-1.5 px-3 font-medium text-slate-800">
                        4. Jembatan Timbang Keluar
                      </td>
                      <td className="py-1.5 px-3 font-mono text-slate-700">
                        {formatDateTimeWib(transaction.weighOutTime)}
                      </td>
                      <td className="py-1.5 px-3 text-slate-700">
                        {transaction.weighOutOperator || '-'}
                      </td>
                      <td className="py-1.5 px-3 text-slate-600">
                        {transaction.weighOutNotes?.trim() ||
                          `Timbang Keluar · Tare ${Math.round(tareKg).toLocaleString('id-ID')} kg · Netto ${Math.round(nettoKg).toLocaleString('id-ID')} kg`}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-1.5 px-3 font-medium text-slate-800">
                        5. Pos Security Keluar (Gate Out)
                      </td>
                      <td className="py-1.5 px-3 font-mono text-slate-700">
                        {transaction.gateOutTime
                          ? formatDateTimeWib(transaction.gateOutTime)
                          : 'Masih di Dalam Pabrik'}
                      </td>
                      <td className="py-1.5 px-3 text-slate-700">
                        {transaction.gateOutOfficer || transaction.securityOfficer || '-'}
                      </td>
                      <td className="py-1.5 px-3 text-slate-600">
                        {transaction.gateOutNotes?.trim() ||
                          (transaction.status === 'COMPLETED'
                            ? 'Penyelesaian armada & checkout gerbang selesai'
                            : 'Menunggu checkout gerbang keluar')}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* Operational Turnaround Duration Summary */}
            <div className="mb-4 p-2.5 bg-amber-50/70 border border-amber-300 rounded-lg text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-slate-800 font-mono">
                <div>
                  <span className="text-[10px] text-amber-900 font-sans block">
                    Waktu Masuk Gerbang (Gate In):
                  </span>
                  <strong>{formatDateTimeWib(transaction.gateInTime)}</strong>
                </div>
                <div>
                  <span className="text-[10px] text-amber-900 font-sans block">
                    Waktu Keluar Gerbang (Gate Out):
                  </span>
                  <strong>
                    {transaction.gateOutTime
                      ? formatDateTimeWib(transaction.gateOutTime)
                      : 'Masih di Dalam'}
                  </strong>
                </div>
                <div>
                  <span className="text-[10px] text-amber-900 font-sans block">
                    Total Durasi Operasional (In - Out):
                  </span>
                  <strong className="text-amber-900 font-bold">{durationInfo.text}</strong>
                </div>
              </div>
            </div>

            {/* Section D: Pernyataan Resmi & Pengesahan 4 Pihak */}
            <div className="pt-3 border-t border-slate-300">
              <p className="text-[11px] text-slate-600 mb-4 leading-relaxed">
                Demikian Berita Acara In Out penerimaan dan penimbangan batubara ini dibuat dengan
                sebenar-benarnya berdasarkan data penimbangan aktual jembatan timbang pabrik dan
                pemeriksaan operasional lapangan untuk dipergunakan sebagaimana mestinya.
              </p>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-center text-xs">
                <div>
                  <p className="text-[10px] font-semibold text-slate-600 mb-10">
                    Pengemudi / Driver
                  </p>
                  <div className="border-b border-slate-400 pb-1 font-semibold text-slate-900">
                    ( {transaction.driverName || '-'} )
                  </div>
                  <p className="text-[9px] text-slate-500 mt-0.5">
                    {transaction.transporterName || 'Transporter'}
                  </p>
                </div>

                <div>
                  <p className="text-[10px] font-semibold text-slate-600 mb-10">
                    Petugas Keamanan (Pos)
                  </p>
                  <div className="border-b border-slate-400 pb-1 font-semibold text-slate-900">
                    ( {transaction.gateOutOfficer || transaction.securityOfficer || 'Petugas Security'} )
                  </div>
                  <p className="text-[9px] text-slate-500 mt-0.5">Gate In / Gate Out</p>
                </div>

                <div>
                  <p className="text-[10px] font-semibold text-slate-600 mb-10">
                    Operator Timbangan
                  </p>
                  <div className="border-b border-slate-400 pb-1 font-semibold text-slate-900">
                    ( {transaction.weighOutOperator || transaction.weighInOperator || 'Operator JT'} )
                  </div>
                  <p className="text-[9px] text-slate-500 mt-0.5">Jembatan Timbang</p>
                </div>

                <div>
                  <p className="text-[10px] font-semibold text-slate-600 mb-10">
                    Checker / Penerimaan
                  </p>
                  <div className="border-b border-slate-400 pb-1 font-semibold text-slate-900">
                    ( {transaction.unloadingChecker || transaction.qcInspector || 'Petugas Stockpile'} )
                  </div>
                  <p className="text-[9px] text-slate-500 mt-0.5">Stockpile &amp; Penerimaan</p>
                </div>
              </div>

              <div className="text-[9px] text-slate-500 text-center mt-5">
                Dicetak otomatis melalui SIMOTUBA · Sistem Monitoring Operasional Batubara ·{' '}
                {new Date().toLocaleString('id-ID')}
              </div>
            </div>
          </div>
        </div>

        {/* Sticky Bottom Actions Bar (Hidden in print) */}
        <div className="shrink-0 p-3 sm:p-4 border-t border-slate-800 bg-slate-900/98 backdrop-blur-md flex flex-wrap items-center justify-between gap-3 print:hidden z-10">
          <div className="text-xs text-slate-400 font-mono-num hidden sm:block">
            Tiket: <strong className="text-slate-200">{displayTicketNumber}</strong> · Plat:{' '}
            <strong className="text-amber-400">{transaction.vehiclePlate}</strong> · PO:{' '}
            <strong className="text-slate-200">{transaction.poNumber}</strong>
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
            <button
              type="button"
              onClick={onClose}
              className="flex items-center justify-center gap-1.5 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white font-bold text-xs rounded-lg border border-slate-700 transition-colors shadow-sm cursor-pointer"
            >
              <X className="w-4 h-4 text-rose-400" />
              <span>Tutup Preview</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="flex items-center justify-center gap-1.5 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white font-bold text-xs rounded-lg border border-slate-700 transition-colors shadow-sm cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Print Halaman</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs rounded-lg transition-colors shadow-sm cursor-pointer"
            >
              <FileDown className="w-4 h-4" />
              <span>Cetak / Download PDF</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
