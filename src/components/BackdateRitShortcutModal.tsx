import React, { useMemo, useState } from 'react';
import {
  Building2,
  Calendar,
  Clock,
  PlusCircle,
  Scale,
  Truck,
  X,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { CoalTransaction, PurchaseOrder } from '../types/coal';
import { getISOWeekInfo } from '../utils/weeklySupplierPdfUtils';
import { calculateToleranceMetrics } from '../utils/toleranceUtils';

interface BackdateRitShortcutModalProps {
  purchaseOrders: PurchaseOrder[];
  transactions: CoalTransaction[];
  initialSupplierName?: string;
  initialDate?: string; // YYYY-MM-DD
  defaultOperatorName?: string;
  onSave: (tx: CoalTransaction) => Promise<void> | void;
  onClose: () => void;
}

type WeightEntryMode = 'NETTO_DIRECT' | 'GROSS_TARE';

const pad2 = (n: number) => String(n).padStart(2, '0');

const getDefaultDateStr = (): string => {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

const generateTicketNumberForDate = (
  dateStr: string,
  transactions: CoalTransaction[]
): string => {
  const parts = dateStr.split('-');
  const yy = parts[0] ? parts[0].slice(-2) : '26';
  const mm = parts[1] || '01';
  const dd = parts[2] || '01';
  const dateCode = `${yy}${mm}${dd}`;
  const prefix = `SJA-${dateCode}-`;
  const legacyPrefix = `WB-${dateCode}-`;

  let maxSeq = 0;
  transactions.forEach((tx) => {
    const tNo = (tx.ticketNumber || '').trim().toUpperCase();
    const matchedPrefix = tNo.startsWith(prefix)
      ? prefix
      : tNo.startsWith(legacyPrefix)
        ? legacyPrefix
        : null;
    if (matchedPrefix) {
      const seqPart = parseInt(tNo.slice(matchedPrefix.length), 10);
      if (!Number.isNaN(seqPart) && seqPart > maxSeq) {
        maxSeq = seqPart;
      }
    }
  });

  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
};

const formatDurationShort = (diffMs: number): string => {
  const totalMins = Math.max(0, Math.round(diffMs / 60000));
  if (totalMins <= 0) return '0 mnt';
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hrs > 0) return mins > 0 ? `${hrs}j ${mins}m` : `${hrs}j`;
  return `${mins} mnt`;
};

export const BackdateRitShortcutModal: React.FC<BackdateRitShortcutModalProps> = ({
  purchaseOrders,
  transactions,
  initialSupplierName,
  initialDate,
  defaultOperatorName = 'Admin Operasional',
  onSave,
  onClose,
}) => {
  const initialPo = useMemo(() => {
    if (initialSupplierName && initialSupplierName !== 'ALL') {
      const target = initialSupplierName.trim().toLowerCase();
      const activeMatch = purchaseOrders.find(
        (po) => po.status === 'ACTIVE' && po.supplierName.trim().toLowerCase() === target
      );
      if (activeMatch) return activeMatch;
      const anyMatch = purchaseOrders.find(
        (po) => po.supplierName.trim().toLowerCase() === target
      );
      if (anyMatch) return anyMatch;
    }
    return purchaseOrders.find((po) => po.status === 'ACTIVE') || purchaseOrders[0] || null;
  }, [purchaseOrders, initialSupplierName]);

  const startDate = initialDate || getDefaultDateStr();

  const [selectedPoId, setSelectedPoId] = useState<string>(initialPo?.id || '');
  const [deliveryDate, setDeliveryDate] = useState<string>(startDate);
  const [jamMasuk, setJamMasuk] = useState<string>('09:00');
  const [jamKeluar, setJamKeluar] = useState<string>('10:30');
  const [exitNextDay, setExitNextDay] = useState<boolean>(false);

  const [vehiclePlate, setVehiclePlate] = useState<string>('');
  const [driverName, setDriverName] = useState<string>('');
  const [transporterName, setTransporterName] = useState<string>('');
  const [ticketNumber, setTicketNumber] = useState<string>(() =>
    generateTicketNumberForDate(startDate, transactions)
  );
  const [ticketManuallyEdited, setTicketManuallyEdited] = useState<boolean>(false);
  const [suratJalanNumber, setSuratJalanNumber] = useState<string>('');

  const [weightMode, setWeightMode] = useState<WeightEntryMode>('NETTO_DIRECT');
  const [directNettoKg, setDirectNettoKg] = useState<string>('');
  const [grossWeightKg, setGrossWeightKg] = useState<string>('');
  const [tareWeightKg, setTareWeightKg] = useState<string>('');
  const [suratJalanWeightKg, setSuratJalanWeightKg] = useState<string>('');

  const [stockpile, setStockpile] = useState<string>(
    initialPo?.destinationStockpile || 'Stockpile Utama'
  );
  const [officerName, setOfficerName] = useState<string>(defaultOperatorName);
  const [notes, setNotes] = useState<string>('Input rit susulan (backdate) via shortcut');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  const selectedPo = useMemo(
    () => purchaseOrders.find((p) => p.id === selectedPoId) || null,
    [purchaseOrders, selectedPoId]
  );

  const weekMeta = useMemo(() => {
    if (!deliveryDate) return null;
    const parts = deliveryDate.split('-').map(Number);
    if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;
    const d = new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
    if (Number.isNaN(d.getTime())) return null;
    return getISOWeekInfo(d);
  }, [deliveryDate]);

  const timeRangePreview = useMemo(() => {
    if (!deliveryDate || !jamMasuk || !jamKeluar) return null;
    const inDate = new Date(`${deliveryDate}T${jamMasuk}:00`);
    const outDate = new Date(`${deliveryDate}T${jamKeluar}:00`);
    if (Number.isNaN(inDate.getTime()) || Number.isNaN(outDate.getTime())) return null;
    if (exitNextDay || outDate.getTime() < inDate.getTime()) {
      outDate.setDate(outDate.getDate() + 1);
    }
    const diffMs = outDate.getTime() - inDate.getTime();
    return {
      inDate,
      outDate,
      diffMs,
      durationLabel: formatDurationShort(diffMs),
      isOvernight: outDate.getDate() !== inDate.getDate(),
    };
  }, [deliveryDate, jamMasuk, jamKeluar, exitNextDay]);

  const weightPreview = useMemo(() => {
    if (weightMode === 'NETTO_DIRECT') {
      const netto = Math.round(Number(directNettoKg) || 0);
      const tare = 12000;
      const gross = netto > 0 ? netto + tare : 0;
      const sj = Math.round(Number(suratJalanWeightKg) || 0) || netto;
      return {
        gross,
        tare: netto > 0 ? tare : 0,
        netto,
        nettoTons: netto / 1000,
        sj,
        valid: netto > 0,
      };
    }

    const gross = Math.round(Number(grossWeightKg) || 0);
    const tare = Math.round(Number(tareWeightKg) || 0);
    const netto = gross > tare && tare > 0 ? gross - tare : 0;
    const sj = Math.round(Number(suratJalanWeightKg) || 0) || netto;
    return {
      gross,
      tare,
      netto,
      nettoTons: netto / 1000,
      sj,
      valid: gross > 0 && tare > 0 && gross > tare,
    };
  }, [weightMode, directNettoKg, grossWeightKg, tareWeightKg, suratJalanWeightKg]);

  const handlePoChange = (nextPoId: string) => {
    setSelectedPoId(nextPoId);
    const found = purchaseOrders.find((p) => p.id === nextPoId);
    if (found?.destinationStockpile) {
      setStockpile(found.destinationStockpile);
    }
  };

  const handleDateChange = (nextDate: string) => {
    setDeliveryDate(nextDate);
    if (!ticketManuallyEdited && nextDate) {
      setTicketNumber(generateTicketNumberForDate(nextDate, transactions));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!selectedPo) {
      setErrorMsg('Pilih Purchase Order (PO) & Supplier terlebih dahulu.');
      return;
    }
    if (!deliveryDate || !timeRangePreview) {
      setErrorMsg('Tanggal kedatangan, Jam Masuk, dan Jam Keluar wajib diisi.');
      return;
    }
    const cleanPlate = vehiclePlate.trim().toUpperCase();
    if (!cleanPlate) {
      setErrorMsg('Nomor Polisi armada wajib diisi.');
      return;
    }
    if (!weightPreview.valid || weightPreview.netto <= 0) {
      setErrorMsg(
        weightMode === 'NETTO_DIRECT'
          ? 'Masukkan Berat Netto (Kg) yang valid (> 0).'
          : 'Berat Gross harus lebih besar dari Berat Tare (> 0).'
      );
      return;
    }

    const finalTicket =
      ticketNumber.trim() || generateTicketNumberForDate(deliveryDate, transactions);
    const finalSjNo =
      suratJalanNumber.trim() || `SJ-${finalTicket.replace(/^(?:WB|SJA)-/i, '')}`;

    // Interpolate intermediate station timestamps proportionally between Gate In and Gate Out
    const inMs = timeRangePreview.inDate.getTime();
    const outMs = timeRangePreview.outDate.getTime();
    const spanMs = Math.max(outMs - inMs, 15 * 60000);

    const gateInTime = timeRangePreview.inDate.toISOString();
    const weighInTime = new Date(inMs + Math.round(spanMs * 0.15)).toISOString();
    const unloadingStartTime = new Date(inMs + Math.round(spanMs * 0.25)).toISOString();
    const unloadingEndTime = new Date(inMs + Math.round(spanMs * 0.72)).toISOString();
    const weighOutTime = new Date(inMs + Math.round(spanMs * 0.88)).toISOString();
    const gateOutTime = timeRangePreview.outDate.toISOString();

    const metrics = calculateToleranceMetrics({
      grossWeight: weightPreview.gross,
      tareWeight: weightPreview.tare,
      suratJalanWeight: weightPreview.sj,
      tolerancePercentage: selectedPo.tolerancePercentage || 5,
    });

    const cleanOfficer = officerName.trim() || defaultOperatorName;
    const nowIso = new Date().toISOString();
    const dayPrefix = deliveryDate.replace(/-/g, '').slice(-6);
    const sameDayCount = transactions.filter(
      (t) => (t.gateInTime || '').slice(0, 10) === deliveryDate
    ).length;

    const newTx: CoalTransaction = {
      id: `tx-backdate-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ticketNumber: finalTicket,
      queueNumber: `Q-${dayPrefix}-${String(sameDayCount + 1).padStart(2, '0')}`,
      poId: selectedPo.id,
      poNumber: selectedPo.poNumber,
      supplierName: selectedPo.supplierName,
      transporterName: transporterName.trim() || selectedPo.supplierName,
      vehiclePlate: cleanPlate,
      driverName: driverName.trim() || '-',
      gateInTime,
      securityOfficer: cleanOfficer,
      tarpCondition: 'BAIK_RAPAT',
      securityNotes: notes.trim() || undefined,
      suratJalanNumber: finalSjNo,
      suratJalanDate: deliveryDate,
      scheduledDeliveryDate: deliveryDate,
      suratJalanWeight: weightPreview.sj,
      suratJalanVerified: true,
      weighInTime,
      grossWeight: weightPreview.gross,
      weighInOperator: cleanOfficer,
      weighInScaleId: 'WB-BACKDATE',
      initialDiscrepancy: weightPreview.gross - weightPreview.sj,
      assignedStockpile: stockpile.trim() || selectedPo.destinationStockpile || 'Stockpile Utama',
      unloadingStartTime,
      unloadingEndTime,
      unloadingStockpile: stockpile.trim() || selectedPo.destinationStockpile || 'Stockpile Utama',
      unloadingChecker: cleanOfficer,
      cleanDumpVerified: true,
      weighOutTime,
      tareWeight: weightPreview.tare,
      weighOutOperator: cleanOfficer,
      weighOutScaleId: 'WB-BACKDATE',
      nettoWeight: metrics.nettoWeight,
      nettoTons: metrics.nettoTons,
      weightDifference: metrics.weightDifference,
      shrinkagePercentage: metrics.shrinkagePercentage,
      toleranceStatus: metrics.toleranceStatus,
      claimPenaltyKg: metrics.claimPenaltyKg,
      weighOutNotes:
        weightMode === 'NETTO_DIRECT'
          ? 'Input susulan (Netto langsung)'
          : notes.trim() || undefined,
      gateOutTime,
      gateOutOfficer: cleanOfficer,
      gateOutNotes: notes.trim() || undefined,
      status: 'COMPLETED',
      syncedToGoogleSheet: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    setIsSaving(true);
    try {
      await onSave(newTx);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal menyimpan rit susulan. Coba lagi.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[85] flex items-center justify-center p-2.5 sm:p-4 bg-slate-900/60 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSaving) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[92vh] bg-white rounded-2xl border border-slate-300 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="shrink-0 px-4 py-3.5 sm:px-5 border-b border-slate-200 bg-amber-50/70 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500 flex items-center justify-center shrink-0 shadow-xs">
              <PlusCircle className="w-5 h-5 text-slate-950" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 leading-tight">
                Shortcut Input Rit Susulan (Backdate)
              </h3>
              <p className="text-[11px] text-slate-600 mt-0.5">
                Catat 1 rit pengiriman lampau yang belum terinput langsung selesai — otomatis masuk grafik, mingguan, PO, &amp; PDF.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label="Tutup form input rit susulan"
            className="p-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {errorMsg && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-red-50 border border-red-300 text-xs font-semibold text-red-800">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* 1. PO & Supplier */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-amber-600" />
              <span>Purchase Order (PO) &amp; Supplier *</span>
            </label>
            <select
              value={selectedPoId}
              onChange={(e) => handlePoChange(e.target.value)}
              required
              className="w-full bg-white border border-slate-300 focus:border-amber-500 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none"
            >
              {purchaseOrders.length === 0 && (
                <option value="">Belum ada PO terdaftar</option>
              )}
              {purchaseOrders.map((po) => (
                <option key={po.id} value={po.id}>
                  PO {po.poNumber} · {po.supplierName} ({po.status})
                </option>
              ))}
            </select>
          </div>

          {/* 2. Tanggal & Jam Masuk / Keluar */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-amber-600" />
                <span>Tanggal &amp; Timeline Kedatangan *</span>
              </span>
              {weekMeta && (
                <span className="px-2 py-0.5 rounded-md bg-amber-100 border border-amber-300 text-[10.5px] font-bold font-mono-num text-amber-950">
                  Masuk {weekMeta.shortLabel} · {weekMeta.rangeShort}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Tanggal Kedatangan
                </label>
                <input
                  type="date"
                  value={deliveryDate}
                  onChange={(e) => handleDateChange(e.target.value)}
                  required
                  className="w-full bg-white border border-slate-300 focus:border-amber-500 rounded-lg px-2.5 py-1.5 text-xs font-mono-num font-semibold text-slate-900 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Jam Masuk (Gate In)
                </label>
                <input
                  type="time"
                  value={jamMasuk}
                  onChange={(e) => setJamMasuk(e.target.value)}
                  required
                  className="w-full bg-white border border-slate-300 focus:border-amber-500 rounded-lg px-2.5 py-1.5 text-xs font-mono-num font-semibold text-slate-900 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Jam Keluar (Gate Out)
                </label>
                <input
                  type="time"
                  value={jamKeluar}
                  onChange={(e) => setJamKeluar(e.target.value)}
                  required
                  className="w-full bg-white border border-slate-300 focus:border-amber-500 rounded-lg px-2.5 py-1.5 text-xs font-mono-num font-semibold text-slate-900 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={exitNextDay}
                  onChange={(e) => setExitNextDay(e.target.checked)}
                  className="rounded border-slate-400 text-amber-600 focus:ring-amber-500 cursor-pointer"
                />
                <span>Jam keluar hari berikutnya (lintas tengah malam)</span>
              </label>
              {timeRangePreview && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-50 border border-sky-200 text-[11px] font-mono-num font-bold text-sky-900">
                  <Clock className="w-3 h-3 text-sky-700" />
                  <span>Durasi: {timeRangePreview.durationLabel}</span>
                </span>
              )}
            </div>
          </div>

          {/* 3. Data Armada & Dokumen */}
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
              <Truck className="w-3.5 h-3.5 text-amber-600" />
              <span>Data Armada &amp; Dokumen</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  No. Polisi Armada *
                </label>
                <input
                  type="text"
                  value={vehiclePlate}
                  onChange={(e) => setVehiclePlate(e.target.value.toUpperCase())}
                  placeholder="Contoh: L 8862 UU"
                  required
                  className="w-full bg-white border border-slate-300 focus:border-amber-500 rounded-lg px-3 py-1.5 text-xs font-mono-num font-bold text-slate-900 uppercase focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Nama Sopir (Opsional)
                </label>
                <input
                  type="text"
                  value={driverName}
                  onChange={(e) => setDriverName(e.target.value)}
                  placeholder="Nama pengemudi"
                  className="w-full bg-white border border-slate-300 focus:border-amber-500 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-900 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  No. Tiket Timbang
                </label>
                <input
                  type="text"
                  value={ticketNumber}
                  onChange={(e) => {
                    setTicketNumber(e.target.value);
                    setTicketManuallyEdited(true);
                  }}
                  placeholder="SJA-261117-001"
                  className="w-full bg-white border border-slate-300 focus:border-amber-500 rounded-lg px-3 py-1.5 text-xs font-mono-num font-semibold text-slate-900 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  No. Surat Jalan (Opsional)
                </label>
                <input
                  type="text"
                  value={suratJalanNumber}
                  onChange={(e) => setSuratJalanNumber(e.target.value)}
                  placeholder="Otomatis jika dikosongkan"
                  className="w-full bg-white border border-slate-300 focus:border-amber-500 rounded-lg px-3 py-1.5 text-xs font-mono-num text-slate-900 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* 4. Data Timbangan (Netto Langsung / Gross-Tare) */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                <Scale className="w-3.5 h-3.5 text-emerald-700" />
                <span>Data Berat Timbangan (Kg) *</span>
              </span>
              <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setWeightMode('NETTO_DIRECT')}
                  className={`px-2.5 py-1 rounded-md font-bold transition-colors cursor-pointer ${
                    weightMode === 'NETTO_DIRECT'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Input Netto Langsung
                </button>
                <button
                  type="button"
                  onClick={() => setWeightMode('GROSS_TARE')}
                  className={`px-2.5 py-1 rounded-md font-bold transition-colors cursor-pointer ${
                    weightMode === 'GROSS_TARE'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Input Gross &amp; Tare
                </button>
              </div>
            </div>

            {weightMode === 'NETTO_DIRECT' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Berat Netto (Kg) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={directNettoKg}
                    onChange={(e) => setDirectNettoKg(e.target.value)}
                    placeholder="Contoh: 34250"
                    required
                    className="w-full bg-white border border-slate-300 focus:border-emerald-500 rounded-lg px-3 py-1.5 text-xs font-mono-num font-bold text-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Berat Surat Jalan (Kg) — Opsional
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={suratJalanWeightKg}
                    onChange={(e) => setSuratJalanWeightKg(e.target.value)}
                    placeholder="Sama dgn Netto jika kosong"
                    className="w-full bg-white border border-slate-300 focus:border-emerald-500 rounded-lg px-3 py-1.5 text-xs font-mono-num text-slate-900 focus:outline-none"
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Berat Gross (Kg) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={grossWeightKg}
                    onChange={(e) => setGrossWeightKg(e.target.value)}
                    placeholder="Contoh: 46500"
                    required
                    className="w-full bg-white border border-slate-300 focus:border-emerald-500 rounded-lg px-3 py-1.5 text-xs font-mono-num font-bold text-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Berat Tare (Kg) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={tareWeightKg}
                    onChange={(e) => setTareWeightKg(e.target.value)}
                    placeholder="Contoh: 12250"
                    required
                    className="w-full bg-white border border-slate-300 focus:border-emerald-500 rounded-lg px-3 py-1.5 text-xs font-mono-num font-bold text-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Berat Surat Jalan (Kg)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={suratJalanWeightKg}
                    onChange={(e) => setSuratJalanWeightKg(e.target.value)}
                    placeholder="Opsional"
                    className="w-full bg-white border border-slate-300 focus:border-emerald-500 rounded-lg px-3 py-1.5 text-xs font-mono-num text-slate-900 focus:outline-none"
                  />
                </div>
              </div>
            )}

            {/* Live Netto Summary Strip */}
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/80 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-emerald-900">Hasil Hitung Netto:</span>
              <div className="font-mono-num font-extrabold text-emerald-800">
                {weightPreview.netto > 0 ? (
                  <>
                    {weightPreview.netto.toLocaleString('id-ID')} Kg{' '}
                    <span className="text-emerald-700 font-bold">
                      (
                      {weightPreview.nettoTons.toLocaleString('id-ID', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}{' '}
                      Ton)
                    </span>
                  </>
                ) : (
                  <span className="text-slate-500 font-semibold">Menunggu input berat...</span>
                )}
              </div>
            </div>
          </div>

          {/* 5. Detail Tambahan (Stockpile, Transporter, Petugas, Catatan) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Stockpile Tujuan
              </label>
              <input
                type="text"
                value={stockpile}
                onChange={(e) => setStockpile(e.target.value)}
                placeholder="Stockpile Utama"
                className="w-full bg-white border border-slate-300 focus:border-amber-500 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Ekspedisi / Transporter
              </label>
              <input
                type="text"
                value={transporterName}
                onChange={(e) => setTransporterName(e.target.value)}
                placeholder={selectedPo?.supplierName || 'Opsional'}
                className="w-full bg-white border border-slate-300 focus:border-amber-500 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Petugas Pencatat
              </label>
              <input
                type="text"
                value={officerName}
                onChange={(e) => setOfficerName(e.target.value)}
                placeholder="Nama petugas"
                className="w-full bg-white border border-slate-300 focus:border-amber-500 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Catatan (Opsional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Contoh: Susulan rit tanggal 17 Nov 2026"
              className="w-full bg-white border border-slate-300 focus:border-amber-500 rounded-lg px-3 py-1.5 text-xs text-slate-900 focus:outline-none"
            />
          </div>

          {/* Sticky Footer Actions */}
          <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 transition-colors cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSaving || !selectedPo}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-xs font-extrabold text-slate-950 shadow-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{isSaving ? 'Menyimpan...' : 'Simpan Rit Susulan'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
