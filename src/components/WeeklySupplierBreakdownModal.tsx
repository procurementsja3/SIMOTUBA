import React, { useMemo, useState } from 'react';
import {
  Building2,
  Calendar,
  Download,
  FileText,
  Printer,
  X,
} from 'lucide-react';
import { CoalTransaction, PurchaseOrder } from '../types/coal';
import {
  buildWeeklySupplierBreakdown,
  exportWeeklySupplierPdf,
} from '../utils/weeklySupplierPdfUtils';

interface WeeklySupplierBreakdownModalProps {
  transactions: CoalTransaction[];
  purchaseOrders: PurchaseOrder[];
  registeredSuppliers: string[];
  initialSupplier?: string; // 'ALL' or supplierName
  initialWeekKey?: string; // 'ALL' or 'YYYY-WXX'
  onClose: () => void;
}

const formatTon = (val: number, decimals = 2): string =>
  val.toLocaleString('id-ID', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

export const WeeklySupplierBreakdownModal: React.FC<WeeklySupplierBreakdownModalProps> = ({
  transactions,
  purchaseOrders,
  registeredSuppliers,
  initialSupplier = 'ALL',
  initialWeekKey = 'ALL',
  onClose,
}) => {
  const [selectedSupplier, setSelectedSupplier] = useState<string>(initialSupplier);
  const [selectedWeekKey, setSelectedWeekKey] = useState<string>(initialWeekKey);
  const [isExporting, setIsExporting] = useState<boolean>(false);

  const report = useMemo(
    () =>
      buildWeeklySupplierBreakdown(transactions, purchaseOrders, {
        supplierName: selectedSupplier,
        weekKey: selectedWeekKey,
      }),
    [transactions, purchaseOrders, selectedSupplier, selectedWeekKey]
  );

  // Reset week selection if the chosen week doesn't exist for the newly chosen supplier
  const effectiveWeekKey = useMemo(() => {
    if (selectedWeekKey === 'ALL') return 'ALL';
    const exists = report.allWeeks.some((w) => w.weekKey === selectedWeekKey);
    return exists ? selectedWeekKey : 'ALL';
  }, [selectedWeekKey, report.allWeeks]);

  const effectiveReport = useMemo(() => {
    if (effectiveWeekKey === selectedWeekKey) return report;
    return buildWeeklySupplierBreakdown(transactions, purchaseOrders, {
      supplierName: selectedSupplier,
      weekKey: effectiveWeekKey,
    });
  }, [effectiveWeekKey, selectedWeekKey, report, transactions, purchaseOrders, selectedSupplier]);

  const selectedSupplierLabel =
    selectedSupplier === 'ALL' ? 'Semua Supplier' : selectedSupplier;
  const selectedWeekObj = effectiveReport.allWeeks.find(
    (w) => w.weekKey === effectiveWeekKey
  );
  const selectedWeekLabel = selectedWeekObj
    ? `${selectedWeekObj.shortLabel} (${selectedWeekObj.rangeLabel})`
    : 'Semua Minggu';

  const printedAtLabel = useMemo(() => {
    const now = new Date();
    return now.toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }) + ' WIB';
  }, []);

  const handleDownloadPdf = () => {
    if (effectiveReport.suppliers.length === 0) return;
    setIsExporting(true);
    try {
      exportWeeklySupplierPdf(effectiveReport, {
        selectedSupplierLabel,
        selectedWeekLabel,
        includeTxDetails: true,
      });
    } finally {
      setTimeout(() => setIsExporting(false), 300);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-xs print:static print:p-0 print:bg-white"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-5xl max-h-[92vh] bg-white rounded-2xl border border-slate-300 shadow-2xl flex flex-col overflow-hidden print:max-h-none print:shadow-none print:border-none print:rounded-none">
        {/* Top Modal Controls Header (Hidden on Print) */}
        <div className="shrink-0 px-4 py-3 sm:px-5 border-b border-slate-200 bg-slate-50 flex flex-col gap-3 print:hidden">
          <div className="flex items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-amber-100 border border-amber-300 flex items-center justify-center shrink-0">
                <FileText className="w-4.5 h-4.5 text-amber-800" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-bold text-slate-900 leading-tight">
                  Pratinjau &amp; Export PDF Breakdown Mingguan Per Supplier
                </h3>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Rincian pengiriman per minggu lengkap dengan data tanggal, ritase, tonase netto, dan armada.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup pratinjau PDF"
              className="p-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Filter & Action Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              {/* Supplier Filter */}
              <div className="relative flex items-center">
                <Building2 className="w-3.5 h-3.5 text-amber-700 absolute left-2.5 pointer-events-none" />
                <select
                  aria-label="Filter Supplier Laporan PDF"
                  value={selectedSupplier}
                  onChange={(e) => setSelectedSupplier(e.target.value)}
                  className="bg-white border border-slate-300 hover:border-amber-500 rounded-lg pl-8 pr-6 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer max-w-[230px]"
                >
                  <option value="ALL">Semua Supplier ({registeredSuppliers.length})</option>
                  {registeredSuppliers.map((sup) => (
                    <option key={sup} value={sup}>
                      {sup}
                    </option>
                  ))}
                </select>
              </div>

              {/* Week Filter */}
              <div className="relative flex items-center">
                <Calendar className="w-3.5 h-3.5 text-blue-700 absolute left-2.5 pointer-events-none" />
                <select
                  aria-label="Filter Minggu Laporan PDF"
                  value={effectiveWeekKey}
                  onChange={(e) => setSelectedWeekKey(e.target.value)}
                  className="bg-white border border-slate-300 hover:border-blue-500 rounded-lg pl-8 pr-6 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer max-w-[260px]"
                >
                  <option value="ALL">
                    Semua Minggu ({effectiveReport.allWeeks.length} Minggu)
                  </option>
                  {effectiveReport.allWeeks.map((wk) => (
                    <option key={wk.weekKey} value={wk.weekKey}>
                      {wk.shortLabel} · {wk.rangeLabel}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handlePrint}
                disabled={effectiveReport.suppliers.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-800 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Cetak</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={effectiveReport.suppliers.length === 0 || isExporting}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-xs font-bold text-slate-950 shadow-xs transition-colors cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{isExporting ? 'Menyiapkan PDF...' : 'Unduh PDF (.pdf)'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Scrollable Printable A4 Document Preview */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-6 bg-slate-100 print:p-0 print:bg-white print:overflow-visible">
          <div
            id="printable-weekly-report"
            className="mx-auto max-w-4xl bg-white text-slate-900 rounded-xl border border-slate-300 shadow-sm p-5 sm:p-7 space-y-5 print:shadow-none print:border-none print:p-0 print:max-w-none"
          >
            {/* Document Letterhead */}
            <div className="pb-4 border-b-4 border-double border-slate-900 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-amber-700">
                  SIMOTUBA · SISTEM MONITORING OPERASIONAL BATUBARA
                </div>
                <div className="text-lg font-black text-slate-900 uppercase tracking-wide mt-0.5 leading-tight">
                  PT SANTOS JAYA ABADI
                </div>
                <h2 className="text-sm font-bold text-slate-800 tracking-tight mt-0.5">
                  Rincian Breakdown Pengiriman Per Minggu &amp; Tanggal
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Supplier: <strong className="text-slate-900">{selectedSupplierLabel}</strong> ·
                  Periode: <strong className="text-slate-900">{selectedWeekLabel}</strong>
                </p>
              </div>
              <div className="text-left sm:text-right text-[11px] text-slate-600 font-mono-num">
                <div>Tanggal Cetak</div>
                <div className="font-bold text-slate-900">{printedAtLabel}</div>
              </div>
            </div>

            {effectiveReport.suppliers.length === 0 ? (
              <div className="py-12 text-center rounded-xl border border-dashed border-slate-300 bg-slate-50 text-xs text-slate-500">
                Tidak ada data pengiriman pada kombinasi filter supplier dan minggu yang dipilih.
              </div>
            ) : (
              <>
                {/* 4 KPI Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Total Realisasi
                    </div>
                    <div className="text-base font-extrabold text-emerald-700 font-mono-num mt-0.5">
                      {formatTon(effectiveReport.grandTotalTons)} Ton
                    </div>
                    <div className="text-[11px] text-slate-600 font-mono-num">
                      {effectiveReport.grandTotalRits} Ritase
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Rata-Rata / Rit
                    </div>
                    <div className="text-base font-extrabold text-amber-800 font-mono-num mt-0.5">
                      {formatTon(effectiveReport.grandAvgTonsPerRit)} Ton
                    </div>
                    <div className="text-[11px] text-slate-600">Muatan netto rata-rata</div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Supplier Aktif
                    </div>
                    <div className="text-base font-extrabold text-slate-900 font-mono-num mt-0.5">
                      {effectiveReport.suppliers.length} Supplier
                    </div>
                    <div className="text-[11px] text-slate-600">
                      {effectiveReport.allWeeks.length} Minggu tercatat
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Hari Aktif Kirim
                    </div>
                    <div className="text-base font-extrabold text-slate-900 font-mono-num mt-0.5">
                      {effectiveReport.totalActiveDays} Hari
                    </div>
                    <div className="text-[11px] text-slate-600">Tanggal pengiriman riil</div>
                  </div>
                </div>

                {/* Section 1: Ringkasan Per Supplier */}
                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-900">
                    1. Ringkasan Rata-Rata Per Supplier (Per Minggu)
                  </h4>
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-100 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-700">
                          <th className="py-2 px-3">Nama Supplier</th>
                          <th className="py-2 px-2.5">Minggu Aktif</th>
                          <th className="py-2 px-2.5 text-center">Hari Aktif</th>
                          <th className="py-2 px-2.5 text-right">Rata-Rata / Rit</th>
                          <th className="py-2 px-2.5 text-right">Rata-Rata / Minggu</th>
                          <th className="py-2 px-3 text-right">Total Realisasi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 bg-white">
                        {effectiveReport.suppliers.map((sup) => (
                          <tr key={sup.supplierKey}>
                            <td className="py-2 px-3 font-bold text-slate-900">
                              {sup.supplierName}
                            </td>
                            <td className="py-2 px-2.5 text-[11px] text-slate-600">
                              {sup.weekLabels.join(', ')}
                            </td>
                            <td className="py-2 px-2.5 text-center font-mono-num text-slate-700">
                              {sup.activeDays} Hr
                            </td>
                            <td className="py-2 px-2.5 text-right font-mono-num font-bold text-amber-800 whitespace-nowrap">
                              {formatTon(sup.avgTonsPerRit)} Ton/Rit
                            </td>
                            <td className="py-2 px-2.5 text-right font-mono-num text-slate-800 whitespace-nowrap">
                              <strong>{sup.avgRitsPerWeek.toFixed(1)} Rit</strong>{' '}
                              <span className="text-slate-500">
                                ({formatTon(sup.avgTonsPerWeek, 1)} T)
                              </span>
                            </td>
                            <td className="py-2 px-3 text-right font-mono-num font-bold text-emerald-700 whitespace-nowrap">
                              {formatTon(sup.totalNettoTons)} Ton{' '}
                              <span className="text-slate-500 font-semibold">
                                ({sup.totalRits} Rit)
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Section 2: Breakdown Per Minggu & Tanggal */}
                <div className="space-y-4">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-900">
                    2. Breakdown Rincian Per Minggu &amp; Data Tanggal Pengiriman
                  </h4>

                  {effectiveReport.suppliers.map((sup) => (
                    <div
                      key={sup.supplierKey}
                      className="rounded-xl border border-slate-200 overflow-hidden"
                    >
                      {/* Supplier Header */}
                      <div className="px-3.5 py-2.5 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 font-bold text-xs text-amber-950">
                          <Building2 className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                          <span>{sup.supplierName}</span>
                        </div>
                        <div className="text-[11px] font-mono-num font-bold text-slate-800">
                          Total: {formatTon(sup.totalNettoTons)} Ton · {sup.totalRits} Rit ·
                          Rata-Rata {formatTon(sup.avgTonsPerRit)} Ton/Rit
                        </div>
                      </div>

                      {/* Weeks List */}
                      <div className="divide-y divide-slate-200 bg-white">
                        {sup.weeks.map((wk) => (
                          <div key={wk.weekKey} className="p-3 sm:p-3.5 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-slate-100">
                              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                                <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-300 font-mono-num text-[11px] text-slate-900">
                                  {wk.shortLabel}
                                </span>
                                <span>{wk.fullLabel}</span>
                              </div>
                              <div className="text-[11px] font-mono-num font-semibold text-emerald-700">
                                {wk.activeDays} Hari Aktif · {wk.ritCount} Rit ·{' '}
                                {formatTon(wk.totalNettoTons)} Ton
                              </div>
                            </div>

                            <div className="overflow-x-auto">
                              <table className="w-full text-left border-collapse text-xs">
                                <thead>
                                  <tr className="bg-slate-50 border-y border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                                    <th className="py-1.5 px-2 text-center w-9">No</th>
                                    <th className="py-1.5 px-2.5">Hari &amp; Tanggal</th>
                                    <th className="py-1.5 px-2 text-center">Rit</th>
                                    <th className="py-1.5 px-2 text-center">Jam Masuk</th>
                                    <th className="py-1.5 px-2 text-center">Jam Keluar</th>
                                    <th className="py-1.5 px-2 text-center">Durasi</th>
                                    <th className="py-1.5 px-2.5">No. Polisi</th>
                                    <th className="py-1.5 px-2.5">No. PO</th>
                                    <th className="py-1.5 px-2.5">No. Tiket / SJ</th>
                                    <th className="py-1.5 px-2.5 text-right">Netto (Kg)</th>
                                    <th className="py-1.5 px-2.5 text-right">Tonase Netto</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {wk.ritRows.map((rit, idx) => (
                                    <tr key={rit.id} className="hover:bg-slate-50/70">
                                      <td className="py-1.5 px-2 text-center font-mono-num text-slate-500">
                                        {idx + 1}
                                      </td>
                                      <td className="py-1.5 px-2.5 font-semibold text-slate-900 whitespace-nowrap">
                                        {rit.dateLabel}
                                      </td>
                                      <td className="py-1.5 px-2 text-center whitespace-nowrap">
                                        <span className="inline-block px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono-num text-[10px] font-bold text-slate-700">
                                          Rit {rit.dayRitIndex}
                                        </span>
                                      </td>
                                      <td className="py-1.5 px-2 text-center font-mono-num text-[11px] font-semibold text-slate-800 whitespace-nowrap">
                                        {rit.jamMasukLabel}
                                      </td>
                                      <td className="py-1.5 px-2 text-center font-mono-num text-[11px] text-slate-600 whitespace-nowrap">
                                        {rit.jamKeluarLabel}
                                      </td>
                                      <td className="py-1.5 px-2 text-center whitespace-nowrap">
                                        <span className="inline-block px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 font-mono-num text-[10.5px] font-bold text-sky-900">
                                          {rit.durationLabel}
                                        </span>
                                      </td>
                                      <td className="py-1.5 px-2.5 font-mono-num font-bold text-slate-900 whitespace-nowrap">
                                        {rit.plateNumber}
                                      </td>
                                      <td className="py-1.5 px-2.5 font-mono-num font-semibold text-slate-700 whitespace-nowrap">
                                        {rit.poNumber}
                                      </td>
                                      <td className="py-1.5 px-2.5 font-mono-num text-[11px] text-slate-600 whitespace-nowrap">
                                        {rit.ticketNumber}
                                        {rit.suratJalanNo && rit.suratJalanNo !== '-' && (
                                          <span className="text-slate-500">
                                            {' '}
                                            · SJ {rit.suratJalanNo}
                                          </span>
                                        )}
                                      </td>
                                      <td className="py-1.5 px-2.5 text-right font-mono-num font-semibold text-slate-800 whitespace-nowrap">
                                        {Math.round(rit.nettoKg).toLocaleString('id-ID')} Kg
                                      </td>
                                      <td className="py-1.5 px-2.5 text-right font-mono-num font-bold text-emerald-700 whitespace-nowrap">
                                        {formatTon(rit.nettoTons)} Ton
                                      </td>
                                    </tr>
                                  ))}
                                  {/* Weekly Subtotal Row */}
                                  <tr className="bg-emerald-50/80 border-t border-emerald-200 font-bold text-emerald-950">
                                    <td colSpan={9} className="py-1.5 px-2.5">
                                      Subtotal {wk.shortLabel} ({wk.ritCount} Rit · {wk.activeDays} Hari Aktif · Rata-Rata{' '}
                                      <span className="font-mono-num">
                                        {formatTon(wk.avgTonsPerRit)} Ton/Rit
                                      </span>
                                      {wk.avgDurationLabel !== '-' && (
                                        <span>
                                          {' '}
                                          · Avg Durasi{' '}
                                          <span className="font-mono-num">{wk.avgDurationLabel}</span>
                                        </span>
                                      )}
                                      )
                                    </td>
                                    <td className="py-1.5 px-2.5 text-right font-mono-num whitespace-nowrap">
                                      {Math.round(wk.totalNettoKg).toLocaleString('id-ID')} Kg
                                    </td>
                                    <td className="py-1.5 px-2.5 text-right font-mono-num whitespace-nowrap">
                                      {formatTon(wk.totalNettoTons)} Ton
                                    </td>
                                  </tr>
                                </tbody>
                              </table>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Document Footer */}
                <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-slate-500">
                  <span>
                    * Data rincian mingguan &amp; harian dihitung 100% dari tonase netto transaksi riil.
                  </span>
                  <span className="font-mono-num font-semibold text-slate-700">
                    SIMOTUBA · {printedAtLabel}
                  </span>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
