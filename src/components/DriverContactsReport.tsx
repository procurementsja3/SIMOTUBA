import React, { useMemo, useState, useEffect } from 'react';
import {
  Phone,
  Search,
  Download,
  Copy,
  Check,
  MessageCircle,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Users,
  Truck,
  Pencil,
  X,
  Save,
  FilterX,
  FileText,
  Building2,
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { CoalTransaction } from '../types/coal';
import { downloadCsvFile } from '../utils/csvUtils';
import { formatDisplayTicketNumber } from '../utils/ticketUtils';

interface DriverContactsReportProps {
  transactions: CoalTransaction[];
  onUpdateTransaction?: (updatedTx: CoalTransaction) => void;
  canEditTransactions?: boolean;
}

type PhoneFilterMode = 'ALL' | 'HAS_PHONE' | 'MISSING_PHONE';
type ViewMode = 'UNIQUE_DRIVERS' | 'ALL_ARRIVALS';

interface DriverContactRecord {
  key: string;
  driverName: string;
  isPlaceholderName: boolean;
  primaryPhone: string;
  alternatePhones: string[];
  driverIdNumber: string;
  vehiclePlates: string[];
  transporters: string[];
  suppliers: string[];
  poNumbers: string[];
  totalTrips: number;
  lastGateInIso: string;
  latestTx: CoalTransaction;
  trips: CoalTransaction[];
}

const isPlaceholderDriverName = (raw?: string): boolean => {
  const cleaned = (raw || '').trim().replace(/\s+/g, ' ').toUpperCase();
  if (!cleaned) return true;
  if (/^[-–—_.?]+$/.test(cleaned)) return true;
  return ['N/A', 'NA', 'NONE', 'TIDAK ADA', 'TANPA NAMA', 'DRIVER TANPA NAMA', 'UNKNOWN'].includes(
    cleaned
  );
};

const normalizeDriverKey = (
  name?: string,
  phone?: string,
  vehiclePlate?: string,
  txId?: string
): string => {
  const cleanName = (name || '').trim().replace(/\s+/g, ' ').toUpperCase();
  if (!isPlaceholderDriverName(cleanName)) return cleanName;
  const cleanPhone = (phone || '').replace(/[^0-9+]/g, '');
  if (cleanPhone) return `PHONE:${cleanPhone}`;
  const cleanPlate = (vehiclePlate || '').trim().toUpperCase();
  if (cleanPlate) return `PLATE:${cleanPlate}`;
  return txId ? `TX:${txId}` : '';
};

const normalizePhoneDigits = (raw?: string): string => {
  const cleaned = (raw || '').trim();
  if (!cleaned || cleaned === '-') return '';
  return cleaned;
};

const toWhatsAppNumber = (phone: string): string | null => {
  const digits = phone.replace(/[^0-9]/g, '');
  if (digits.length < 8) return null;
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('62')) return digits;
  if (digits.startsWith('8')) return `62${digits}`;
  return digits;
};

const formatDisplayDateTime = (iso?: string): string => {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const isGeneratedPlaceholderId = (val?: string): boolean => {
  if (!val) return true;
  return /^ID-\d{6}$/i.test(val.trim());
};

export const DriverContactsReport: React.FC<DriverContactsReportProps> = ({
  transactions,
  onUpdateTransaction,
  canEditTransactions = false,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [phoneFilter, setPhoneFilter] = useState<PhoneFilterMode>('ALL');
  const [viewMode, setViewMode] = useState<ViewMode>('UNIQUE_DRIVERS');
  const [supplierFilter, setSupplierFilter] = useState('');
  const [expandedDriverKey, setExpandedDriverKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [editingDriver, setEditingDriver] = useState<DriverContactRecord | null>(null);
  const [editingTxDirect, setEditingTxDirect] = useState<CoalTransaction | null>(null);
  const [editForm, setEditForm] = useState({
    driverName: '',
    driverPhone: '',
    driverIdNumber: '',
  });
  const [editError, setEditError] = useState<string | null>(null);

  const PAGE_SIZE = 15;

  // Aggregate sorted arrivals & unique driver contacts from Pos Security check-in / transaction records
  const sortedTransactions = useMemo(() => {
    return [...transactions].sort((a, b) => {
      const tA = new Date(a.gateInTime || a.suratJalanDate || a.createdAt || 0).getTime();
      const tB = new Date(b.gateInTime || b.suratJalanDate || b.createdAt || 0).getTime();
      return tB - tA;
    });
  }, [transactions]);

  const driverRecords = useMemo<DriverContactRecord[]>(() => {
    const map = new Map<
      string,
      {
        driverName: string;
        isPlaceholderName: boolean;
        phones: string[];
        idNumbers: string[];
        plates: Set<string>;
        transporters: Set<string>;
        suppliers: Set<string>;
        poNumbers: Set<string>;
        lastGateInIso: string;
        latestTx: CoalTransaction;
        trips: CoalTransaction[];
      }
    >();

    sortedTransactions.forEach((tx) => {
      const rawName = (tx.driverName || '').trim().replace(/\s+/g, ' ');
      const placeholderName = isPlaceholderDriverName(rawName);
      const cleanName = placeholderName ? '' : rawName;
      const cleanPhone = normalizePhoneDigits(tx.driverPhone);
      const key = normalizeDriverKey(cleanName, cleanPhone, tx.vehiclePlate, tx.id);
      if (!key) return;

      let entry = map.get(key);
      if (!entry) {
        entry = {
          driverName: cleanName || 'Driver Belum Bernama',
          isPlaceholderName: !cleanName,
          phones: [],
          idNumbers: [],
          plates: new Set<string>(),
          transporters: new Set<string>(),
          suppliers: new Set<string>(),
          poNumbers: new Set<string>(),
          lastGateInIso: tx.gateInTime || tx.suratJalanDate || tx.createdAt || '',
          latestTx: tx,
          trips: [],
        };
        map.set(key, entry);
      }

      entry.trips.push(tx);

      if (cleanPhone && !entry.phones.includes(cleanPhone)) {
        entry.phones.push(cleanPhone);
      }

      const rawId = (tx.driverIdNumber || '').trim();
      if (rawId && !entry.idNumbers.includes(rawId)) {
        entry.idNumbers.push(rawId);
      }

      const plate = (tx.vehiclePlate || '').trim().toUpperCase();
      if (plate) entry.plates.add(plate);

      const transporter = (tx.transporterName || '').trim();
      if (transporter) entry.transporters.add(transporter);

      const supplier = (tx.supplierName || '').trim();
      if (supplier) entry.suppliers.add(supplier);

      const poNum = (tx.poNumber || '').trim();
      if (poNum) entry.poNumbers.add(poNum);
    });

    return Array.from(map.entries()).map(([key, item]) => {
      const realId =
        item.idNumbers.find((idVal) => !isGeneratedPlaceholderId(idVal)) ||
        item.idNumbers[0] ||
        '';
      const primaryPhone = item.phones[0] || '';
      const alternatePhones = item.phones.slice(1);

      return {
        key,
        driverName: item.driverName,
        isPlaceholderName: item.isPlaceholderName,
        primaryPhone,
        alternatePhones,
        driverIdNumber: realId,
        vehiclePlates: Array.from(item.plates),
        transporters: Array.from(item.transporters),
        suppliers: Array.from(item.suppliers),
        poNumbers: Array.from(item.poNumbers),
        totalTrips: item.trips.length,
        lastGateInIso: item.lastGateInIso,
        latestTx: item.latestTx,
        trips: item.trips,
      };
    });
  }, [sortedTransactions]);

  const supplierOptions = useMemo(() => {
    const set = new Set<string>();
    driverRecords.forEach((d) => {
      d.suppliers.forEach((s) => set.add(s));
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [driverRecords]);

  const filteredDrivers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return driverRecords.filter((d) => {
      if (phoneFilter === 'HAS_PHONE' && !d.primaryPhone) return false;
      if (phoneFilter === 'MISSING_PHONE' && d.primaryPhone) return false;
      if (supplierFilter && !d.suppliers.includes(supplierFilter)) return false;

      if (q) {
        const matchesName = d.driverName.toLowerCase().includes(q);
        const matchesPhone =
          d.primaryPhone.toLowerCase().includes(q) ||
          d.alternatePhones.some((p) => p.toLowerCase().includes(q));
        const matchesPlate = d.vehiclePlates.some((p) => p.toLowerCase().includes(q));
        const matchesTransporter = d.transporters.some((t) => t.toLowerCase().includes(q));
        const matchesSupplier = d.suppliers.some((s) => s.toLowerCase().includes(q));
        const matchesPo = d.poNumbers.some((po) => po.toLowerCase().includes(q));
        const matchesId = d.driverIdNumber.toLowerCase().includes(q);
        if (
          !matchesName &&
          !matchesPhone &&
          !matchesPlate &&
          !matchesTransporter &&
          !matchesSupplier &&
          !matchesPo &&
          !matchesId
        ) {
          return false;
        }
      }

      return true;
    });
  }, [driverRecords, searchQuery, phoneFilter, supplierFilter]);

  const filteredArrivals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortedTransactions.filter((tx) => {
      const phone = normalizePhoneDigits(tx.driverPhone);
      if (phoneFilter === 'HAS_PHONE' && !phone) return false;
      if (phoneFilter === 'MISSING_PHONE' && phone) return false;
      if (supplierFilter && (tx.supplierName || '').trim() !== supplierFilter) return false;

      if (q) {
        const matchesName = (tx.driverName || '').toLowerCase().includes(q);
        const matchesPhone = phone.toLowerCase().includes(q);
        const matchesPlate = (tx.vehiclePlate || '').toLowerCase().includes(q);
        const matchesTransporter = (tx.transporterName || '').toLowerCase().includes(q);
        const matchesSupplier = (tx.supplierName || '').toLowerCase().includes(q);
        const matchesPo = (tx.poNumber || '').toLowerCase().includes(q);
        const matchesId = (tx.driverIdNumber || '').toLowerCase().includes(q);
        const matchesTicket = formatDisplayTicketNumber(tx.ticketNumber).toLowerCase().includes(q);
        if (
          !matchesName &&
          !matchesPhone &&
          !matchesPlate &&
          !matchesTransporter &&
          !matchesSupplier &&
          !matchesPo &&
          !matchesId &&
          !matchesTicket
        ) {
          return false;
        }
      }

      return true;
    });
  }, [sortedTransactions, searchQuery, phoneFilter, supplierFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, phoneFilter, supplierFilter, viewMode, driverRecords.length, sortedTransactions.length]);

  const activeTotalCount =
    viewMode === 'ALL_ARRIVALS' ? filteredArrivals.length : filteredDrivers.length;
  const totalPages = Math.max(1, Math.ceil(activeTotalCount / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * PAGE_SIZE;
  const paginatedDrivers = useMemo(
    () => filteredDrivers.slice(startIndex, startIndex + PAGE_SIZE),
    [filteredDrivers, startIndex]
  );
  const paginatedArrivals = useMemo(
    () => filteredArrivals.slice(startIndex, startIndex + PAGE_SIZE),
    [filteredArrivals, startIndex]
  );

  const stats = useMemo(() => {
    const totalDrivers = driverRecords.length;
    const withPhone = driverRecords.filter((d) => Boolean(d.primaryPhone)).length;
    const withoutPhone = totalDrivers - withPhone;
    const totalArrivals = sortedTransactions.length;
    const arrivalsWithPhone = sortedTransactions.filter((tx) =>
      Boolean(normalizePhoneDigits(tx.driverPhone))
    ).length;
    const arrivalsWithoutPhone = totalArrivals - arrivalsWithPhone;
    return {
      totalDrivers,
      withPhone,
      withoutPhone,
      totalArrivals,
      arrivalsWithPhone,
      arrivalsWithoutPhone,
    };
  }, [driverRecords, sortedTransactions]);

  // Rekapitulasi per Vendor (Supplier) untuk kategori Memiliki No. HP & Belum Ada No. HP (urut terbanyak)
  const vendorPhoneRanking = useMemo(() => {
    const map = new Map<string, { vendorName: string; withPhone: number; withoutPhone: number }>();

    driverRecords.forEach((driver) => {
      const hasPhone = Boolean(driver.primaryPhone);
      driver.suppliers.forEach((sup) => {
        const cleanSup = sup.trim();
        if (!cleanSup) return;
        const entry = map.get(cleanSup) || {
          vendorName: cleanSup,
          withPhone: 0,
          withoutPhone: 0,
        };
        if (hasPhone) {
          entry.withPhone += 1;
        } else {
          entry.withoutPhone += 1;
        }
        map.set(cleanSup, entry);
      });
    });

    const allVendors = Array.from(map.values());

    const withPhoneTop = allVendors
      .filter((v) => v.withPhone > 0)
      .sort((a, b) => b.withPhone - a.withPhone || a.vendorName.localeCompare(b.vendorName, 'id'));

    const withoutPhoneTop = allVendors
      .filter((v) => v.withoutPhone > 0)
      .sort(
        (a, b) => b.withoutPhone - a.withoutPhone || a.vendorName.localeCompare(b.vendorName, 'id')
      );

    return { withPhoneTop, withoutPhoneTop };
  }, [driverRecords]);

  const isFilterActive = Boolean(searchQuery.trim() || phoneFilter !== 'ALL' || supplierFilter);

  const handleResetFilters = () => {
    setSearchQuery('');
    setPhoneFilter('ALL');
    setSupplierFilter('');
  };

  const handleSelectVendorBreakdown = (vendorName: string, targetMode: 'HAS_PHONE' | 'MISSING_PHONE') => {
    if (supplierFilter === vendorName && phoneFilter === targetMode) {
      setSupplierFilter('');
      setPhoneFilter('ALL');
      return;
    }
    setSearchQuery('');
    setSupplierFilter(vendorName);
    setPhoneFilter(targetMode);
  };

  const handleCopyPhone = async (key: string, phone: string) => {
    if (!phone) return;
    try {
      await navigator.clipboard.writeText(phone);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2000);
    } catch {
      // Clipboard API fallback ignored if restricted
    }
  };

  const handleExportCsv = () => {
    const todayStr = new Date().toISOString().slice(0, 10);
    if (viewMode === 'ALL_ARRIVALS') {
      const headers = [
        'No',
        'Tgl Masuk Posko',
        'No. Tiket',
        'Nama Driver',
        'No. Handphone / WhatsApp',
        'No. SIM / KTP',
        'Nopol Armada',
        'Transporter / Angkutan',
        'Supplier Batubara',
        'Nomor PO',
        'Status',
      ];
      const rows = filteredArrivals.map((tx, idx) => [
        idx + 1,
        formatDisplayDateTime(tx.gateInTime || tx.suratJalanDate || tx.createdAt),
        formatDisplayTicketNumber(tx.ticketNumber),
        isPlaceholderDriverName(tx.driverName) ? 'Driver Belum Bernama' : tx.driverName,
        normalizePhoneDigits(tx.driverPhone) || '-',
        !isGeneratedPlaceholderId(tx.driverIdNumber) ? tx.driverIdNumber || '-' : '-',
        tx.vehiclePlate || '-',
        tx.transporterName || '-',
        tx.supplierName || '-',
        tx.poNumber || '-',
        tx.status,
      ]);
      downloadCsvFile(`SIMOTUBA_Semua_Kedatangan_Driver_${todayStr}.csv`, headers, rows);
      return;
    }

    const headers = [
      'No',
      'Nama Driver',
      'No. Handphone / WhatsApp',
      'No. HP Alternatif',
      'No. SIM / KTP',
      'Nopol Armada',
      'Transporter / Angkutan',
      'Supplier Batubara',
      'Nomor PO',
      'Total Kedatangan (Rit)',
      'Terakhir Masuk Posko',
    ];

    const rows = filteredDrivers.map((d, idx) => [
      idx + 1,
      d.driverName,
      d.primaryPhone || '-',
      d.alternatePhones.join(' / ') || '-',
      d.driverIdNumber || '-',
      d.vehiclePlates.join(', ') || '-',
      d.transporters.join(', ') || '-',
      d.suppliers.join(', ') || '-',
      d.poNumbers.join(', ') || '-',
      d.totalTrips,
      formatDisplayDateTime(d.lastGateInIso),
    ]);

    downloadCsvFile(`SIMOTUBA_Rekap_Kontak_Driver_${todayStr}.csv`, headers, rows);
  };

  const handleExportPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const todayStr = new Date().toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });

    const isAllArrivals = viewMode === 'ALL_ARRIVALS';

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(15, 23, 42);
    doc.text(
      isAllArrivals
        ? 'SIMOTUBA — Daftar Semua Kedatangan Driver Pos Security'
        : 'SIMOTUBA — Rekapitulasi Kontak Driver Batubara',
      14,
      15
    );

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text(
      isAllArrivals
        ? `Sumber: Registrasi Awal Pos Security (Gate In) · Dicetak ${todayStr} · Total ${filteredArrivals.length} Kedatangan (Rit)`
        : `Sumber: Registrasi Awal Pos Security (Gate In) · Dicetak ${todayStr} · Total ${filteredDrivers.length} Driver Unik (${stats.totalArrivals} Rit)`,
      14,
      21
    );

    autoTable(doc, {
      startY: 26,
      head: isAllArrivals
        ? [
            [
              'No',
              'Tgl Masuk Posko',
              'No. Tiket',
              'Nama Driver',
              'No. Handphone / WA',
              'Nopol Armada',
              'Transporter',
              'Supplier / PO',
              'Status',
            ],
          ]
        : [
            [
              'No',
              'Nama Driver',
              'No. Handphone / WA',
              'No. SIM / KTP',
              'Nopol Armada',
              'Transporter',
              'Supplier',
              'Total Rit',
              'Terakhir Masuk Posko',
            ],
          ],
      body: isAllArrivals
        ? filteredArrivals.map((tx, idx) => [
            String(idx + 1),
            formatDisplayDateTime(tx.gateInTime || tx.suratJalanDate || tx.createdAt),
            formatDisplayTicketNumber(tx.ticketNumber),
            isPlaceholderDriverName(tx.driverName) ? 'Driver Belum Bernama' : tx.driverName,
            normalizePhoneDigits(tx.driverPhone) || 'Belum terdata',
            tx.vehiclePlate || '-',
            tx.transporterName || '-',
            `${tx.supplierName || '-'} · ${tx.poNumber || '-'}`,
            tx.status,
          ])
        : filteredDrivers.map((d, idx) => [
            String(idx + 1),
            d.driverName,
            d.primaryPhone
              ? d.alternatePhones.length > 0
                ? `${d.primaryPhone}\n(Alt: ${d.alternatePhones.join(', ')})`
                : d.primaryPhone
              : 'Belum terdata',
            d.driverIdNumber || '-',
            d.vehiclePlates.join(', ') || '-',
            d.transporters.join(', ') || '-',
            d.suppliers.join(', ') || '-',
            `${d.totalTrips} Rit`,
            formatDisplayDateTime(d.lastGateInIso),
          ]),
      styles: {
        fontSize: 8,
        cellPadding: 2.5,
        textColor: [15, 23, 42],
        lineColor: [203, 213, 225],
        lineWidth: 0.2,
      },
      headStyles: {
        fillColor: [241, 245, 249],
        textColor: [30, 41, 59],
        fontStyle: 'bold',
      },
      columnStyles: isAllArrivals
        ? {
            0: { halign: 'center', cellWidth: 10 },
          }
        : {
            0: { halign: 'center', cellWidth: 10 },
            7: { halign: 'right', cellWidth: 18 },
          },
      didDrawPage: (data) => {
        doc.setFontSize(8);
        doc.setTextColor(100, 116, 139);
        doc.text(
          `Halaman ${data.pageNumber}`,
          pageWidth - 14,
          doc.internal.pageSize.getHeight() - 8,
          { align: 'right' }
        );
      },
    });

    const fileDate = new Date().toISOString().slice(0, 10);
    doc.save(
      isAllArrivals
        ? `SIMOTUBA_Semua_Kedatangan_Driver_${fileDate}.pdf`
        : `SIMOTUBA_Kontak_Driver_${fileDate}.pdf`
    );
  };

  const handleOpenEdit = (driver: DriverContactRecord) => {
    setEditingTxDirect(null);
    setEditingDriver(driver);
    setEditForm({
      driverName: isPlaceholderDriverName(driver.latestTx.driverName)
        ? ''
        : driver.latestTx.driverName || driver.driverName,
      driverPhone: driver.primaryPhone || driver.latestTx.driverPhone || '',
      driverIdNumber:
        driver.latestTx.driverIdNumber && !isGeneratedPlaceholderId(driver.latestTx.driverIdNumber)
          ? driver.latestTx.driverIdNumber
          : '',
    });
    setEditError(null);
  };

  const handleOpenEditTx = (tx: CoalTransaction) => {
    setEditingDriver(null);
    setEditingTxDirect(tx);
    setEditForm({
      driverName: isPlaceholderDriverName(tx.driverName) ? '' : tx.driverName || '',
      driverPhone: normalizePhoneDigits(tx.driverPhone),
      driverIdNumber:
        tx.driverIdNumber && !isGeneratedPlaceholderId(tx.driverIdNumber) ? tx.driverIdNumber : '',
    });
    setEditError(null);
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    const targetTx = editingTxDirect || editingDriver?.latestTx;
    if (!targetTx || !onUpdateTransaction) return;

    const cleanName = editForm.driverName.trim();
    if (!cleanName) {
      setEditError('Nama driver tidak boleh kosong.');
      return;
    }

    const updatedTx: CoalTransaction = {
      ...targetTx,
      driverName: cleanName,
      driverPhone: editForm.driverPhone.trim(),
      driverIdNumber: editForm.driverIdNumber.trim() || targetTx.driverIdNumber,
    };

    onUpdateTransaction(updatedTx);
    setEditingDriver(null);
    setEditingTxDirect(null);
  };

  return (
    <div className="space-y-5">
      {/* Header Toolbar */}
      <div className="bg-white border border-slate-300 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 tracking-tight">
            Rekapitulasi Kontak Driver
          </h2>
          <p className="text-xs text-slate-600 mt-1">
            Daftar nama driver dan nomor handphone (WhatsApp) yang terekam otomatis dari registrasi awal di Pos Security.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={activeTotalCount === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download CSV</span>
          </button>

          <button
            type="button"
            onClick={handleExportPdf}
            disabled={activeTotalCount === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-amber-500 hover:bg-amber-600 text-slate-950 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Download PDF</span>
          </button>
        </div>
      </div>

      {/* 4-Column Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => {
            setViewMode('UNIQUE_DRIVERS');
            setPhoneFilter('ALL');
          }}
          className={`text-left bg-white rounded-xl p-4 border transition-colors cursor-pointer ${
            viewMode === 'UNIQUE_DRIVERS' && phoneFilter === 'ALL'
              ? 'border-slate-900 ring-1 ring-slate-900/15'
              : 'border-slate-300 hover:border-slate-400'
          }`}
        >
          <div className="text-xs font-medium text-slate-600">Total Driver Unik</div>
          <div className="text-2xl font-extrabold text-slate-900 font-mono-num mt-1">
            {stats.totalDrivers.toLocaleString('id-ID')}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Nama sama digabung dari {stats.totalArrivals.toLocaleString('id-ID')} rit
          </div>
        </button>

        <button
          type="button"
          onClick={() => setPhoneFilter((prev) => (prev === 'HAS_PHONE' ? 'ALL' : 'HAS_PHONE'))}
          className={`text-left rounded-xl p-4 border transition-colors cursor-pointer ${
            phoneFilter === 'HAS_PHONE'
              ? 'bg-emerald-50/50 border-emerald-500 ring-1 ring-emerald-500/25'
              : 'bg-white border-slate-300 hover:border-emerald-400'
          }`}
        >
          <div className="text-xs font-medium text-slate-600">Memiliki No. HP</div>
          <div className="text-2xl font-extrabold text-emerald-700 font-mono-num mt-1">
            {stats.withPhone.toLocaleString('id-ID')}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {phoneFilter === 'HAS_PHONE' ? 'Filter aktif · klik untuk semua' : 'Siap dihubungi / WhatsApp'}
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            setPhoneFilter((prev) => (prev === 'MISSING_PHONE' ? 'ALL' : 'MISSING_PHONE'))
          }
          className={`text-left rounded-xl p-4 border transition-colors cursor-pointer ${
            phoneFilter === 'MISSING_PHONE'
              ? 'bg-amber-50/60 border-amber-500 ring-1 ring-amber-500/25'
              : 'bg-white border-slate-300 hover:border-amber-400'
          }`}
        >
          <div className="text-xs font-medium text-slate-600">Belum Ada No. HP</div>
          <div className="text-2xl font-extrabold text-amber-700 font-mono-num mt-1">
            {stats.withoutPhone.toLocaleString('id-ID')}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {phoneFilter === 'MISSING_PHONE'
              ? 'Filter aktif · klik untuk semua'
              : 'Perlu dilengkapi saat kedatangan'}
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            setViewMode((prev) => (prev === 'ALL_ARRIVALS' ? 'UNIQUE_DRIVERS' : 'ALL_ARRIVALS'))
          }
          className={`text-left rounded-xl p-4 border transition-colors cursor-pointer ${
            viewMode === 'ALL_ARRIVALS'
              ? 'bg-sky-50/60 border-sky-500 ring-1 ring-sky-500/25'
              : 'bg-white border-slate-300 hover:border-sky-400'
          }`}
        >
          <div className="text-xs font-medium text-slate-600">Total Kedatangan Posko</div>
          <div className="text-2xl font-extrabold text-sky-900 font-mono-num mt-1">
            {stats.totalArrivals.toLocaleString('id-ID')} Rit
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {viewMode === 'ALL_ARRIVALS'
              ? 'Menampilkan semua 1 per 1 · klik untuk gabung'
              : 'Klik untuk lihat seluruh baris kedatangan'}
          </div>
        </button>
      </div>

      {/* Rekap Vendor Klik-Filter: Memiliki No. HP vs Belum Ada No. HP (Urut Terbanyak) */}
      {(vendorPhoneRanking.withPhoneTop.length > 0 ||
        vendorPhoneRanking.withoutPhoneTop.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Kolom Kiri: Vendor dengan Driver Memiliki No. HP Terbanyak */}
          <div className="bg-white border border-slate-300 rounded-xl overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-slate-200 bg-emerald-50/50 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Building2 className="w-4 h-4 text-emerald-700 shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-xs font-extrabold text-slate-900 truncate">
                    Vendor Memiliki No. HP (Terbanyak)
                  </h3>
                  <p className="text-[11px] text-slate-600 truncate">
                    Klik nama vendor untuk menampilkan daftar drivernya
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-bold font-mono-num text-emerald-800 shrink-0">
                {vendorPhoneRanking.withPhoneTop.length} Vendor
              </span>
            </div>

            <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
              {vendorPhoneRanking.withPhoneTop.length === 0 ? (
                <div className="px-4 py-6 text-center text-xs text-slate-500">
                  Belum ada vendor dengan driver yang memiliki No. HP.
                </div>
              ) : (
                vendorPhoneRanking.withPhoneTop.map((vendor, idx) => {
                  const isSelected =
                    supplierFilter === vendor.vendorName && phoneFilter === 'HAS_PHONE';
                  return (
                    <button
                      key={`has-${vendor.vendorName}`}
                      type="button"
                      onClick={() => handleSelectVendorBreakdown(vendor.vendorName, 'HAS_PHONE')}
                      className={`w-full px-4 py-2.5 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-emerald-100/80 text-emerald-950 font-bold'
                          : 'hover:bg-slate-50 text-slate-800'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span className="text-[11px] font-mono-num text-slate-400 w-5 shrink-0">
                          {idx + 1}.
                        </span>
                        <span className="text-xs font-semibold truncate" title={vendor.vendorName}>
                          {vendor.vendorName}
                        </span>
                      </span>
                      <span
                        className={`text-xs font-mono-num font-bold whitespace-nowrap shrink-0 ${
                          isSelected ? 'text-emerald-900' : 'text-emerald-700'
                        }`}
                      >
                        {vendor.withPhone.toLocaleString('id-ID')} Driver
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Kolom Kanan: Vendor dengan Driver Belum Ada No. HP Terbanyak */}
          <div className="bg-white border border-slate-300 rounded-xl overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-slate-200 bg-amber-50/60 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Building2 className="w-4 h-4 text-amber-700 shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-xs font-extrabold text-slate-900 truncate">
                    Vendor Belum Ada No. HP (Terbanyak)
                  </h3>
                  <p className="text-[11px] text-slate-600 truncate">
                    Klik nama vendor untuk menampilkan daftar drivernya
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-bold font-mono-num text-amber-800 shrink-0">
                {vendorPhoneRanking.withoutPhoneTop.length} Vendor
              </span>
            </div>

            <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
              {vendorPhoneRanking.withoutPhoneTop.length === 0 ? (
                <div className="px-4 py-6 text-center text-xs text-slate-500">
                  Seluruh vendor sudah memiliki data No. HP driver.
                </div>
              ) : (
                vendorPhoneRanking.withoutPhoneTop.map((vendor, idx) => {
                  const isSelected =
                    supplierFilter === vendor.vendorName && phoneFilter === 'MISSING_PHONE';
                  return (
                    <button
                      key={`missing-${vendor.vendorName}`}
                      type="button"
                      onClick={() =>
                        handleSelectVendorBreakdown(vendor.vendorName, 'MISSING_PHONE')
                      }
                      className={`w-full px-4 py-2.5 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-amber-100/80 text-amber-950 font-bold'
                          : 'hover:bg-slate-50 text-slate-800'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span className="text-[11px] font-mono-num text-slate-400 w-5 shrink-0">
                          {idx + 1}.
                        </span>
                        <span className="text-xs font-semibold truncate" title={vendor.vendorName}>
                          {vendor.vendorName}
                        </span>
                      </span>
                      <span
                        className={`text-xs font-mono-num font-bold whitespace-nowrap shrink-0 ${
                          isSelected ? 'text-amber-900' : 'text-amber-700'
                        }`}
                      >
                        {vendor.withoutPhone.toLocaleString('id-ID')} Driver
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Search & Filter Bar + Table Card */}
      <div className="bg-white border border-slate-300 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-slate-50/70">
          <div className="flex flex-1 flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama driver, no. HP, nopol, transporter, atau supplier..."
                className="w-full pl-9 pr-8 py-2 text-xs rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:border-amber-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label="Hapus pencarian"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              aria-label="Filter Supplier"
              value={supplierFilter}
              onChange={(e) => setSupplierFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white text-slate-800 focus:outline-none focus:border-amber-500 cursor-pointer"
            >
              <option value="">Semua Supplier</option>
              {supplierOptions.map((sup) => (
                <option key={sup} value={sup}>
                  {sup}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Mode Tampilan Data Driver"
              className="inline-flex items-center gap-1 p-1 bg-sky-50/80 rounded-lg border border-sky-200"
            >
              <button
                type="button"
                onClick={() => setViewMode('UNIQUE_DRIVERS')}
                className={`px-2.5 py-1.5 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === 'UNIQUE_DRIVERS'
                    ? 'bg-white text-slate-900 shadow-xs border border-sky-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Driver Unik ({stats.totalDrivers})
              </button>
              <button
                type="button"
                onClick={() => setViewMode('ALL_ARRIVALS')}
                className={`px-2.5 py-1.5 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === 'ALL_ARRIVALS'
                    ? 'bg-white text-sky-900 shadow-xs border border-sky-300'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Semua Kedatangan ({stats.totalArrivals} Rit)
              </button>
            </div>

            <div
              role="group"
              aria-label="Filter Ketersediaan No. HP"
              className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200"
            >
              {(
                [
                  {
                    id: 'ALL',
                    label: `Semua (${viewMode === 'ALL_ARRIVALS' ? stats.totalArrivals : stats.totalDrivers})`,
                  },
                  {
                    id: 'HAS_PHONE',
                    label: `Ada No. HP (${viewMode === 'ALL_ARRIVALS' ? stats.arrivalsWithPhone : stats.withPhone})`,
                  },
                  {
                    id: 'MISSING_PHONE',
                    label: `Kosong (${viewMode === 'ALL_ARRIVALS' ? stats.arrivalsWithoutPhone : stats.withoutPhone})`,
                  },
                ] as { id: PhoneFilterMode; label: string }[]
              ).map((tab) => {
                const isActive = phoneFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setPhoneFilter(tab.id)}
                    className={`px-2.5 py-1.5 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {isFilterActive && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FilterX className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        {/* Desktop & Tablet Table */}
        <div className="overflow-x-auto">
          {viewMode === 'ALL_ARRIVALS' ? (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-100 border-b border-slate-300 text-slate-700 text-[11px] font-bold">
                  <th className="py-3 px-3.5 text-center w-12">No</th>
                  <th className="py-3 px-3.5 whitespace-nowrap">Tgl Masuk Posko</th>
                  <th className="py-3 px-3.5 whitespace-nowrap">Nama Driver</th>
                  <th className="py-3 px-3.5 whitespace-nowrap">No. Handphone / WhatsApp</th>
                  <th className="py-3 px-3.5 whitespace-nowrap">No. Tiket &amp; Nopol</th>
                  <th className="py-3 px-3.5 whitespace-nowrap">Transporter / Supplier</th>
                  <th className="py-3 px-3.5 whitespace-nowrap">Status</th>
                  <th className="py-3 px-3.5 text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredArrivals.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 px-4 text-center">
                      <div className="flex flex-col items-center justify-center gap-2 max-w-md mx-auto">
                        <Truck className="w-8 h-8 text-slate-400" />
                        <p className="text-sm font-bold text-slate-800">
                          {sortedTransactions.length === 0
                            ? 'Belum Ada Data Kedatangan Pos Security'
                            : 'Tidak Ada Data Kedatangan Yang Cocok'}
                        </p>
                        <p className="text-xs text-slate-500">
                          {sortedTransactions.length === 0
                            ? 'Seluruh riwayat kedatangan armada akan tampil di sini setelah ada input di Pos Security.'
                            : 'Coba ubah kata kunci pencarian atau reset filter untuk melihat seluruh kedatangan.'}
                        </p>
                        {isFilterActive && (
                          <button
                            type="button"
                            onClick={handleResetFilters}
                            className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-600 text-slate-950 transition-colors cursor-pointer"
                          >
                            <FilterX className="w-3.5 h-3.5" />
                            <span>Reset Semua Filter</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ) : (
                  paginatedArrivals.map((tx, idx) => {
                    const rowNum = startIndex + idx + 1;
                    const phone = normalizePhoneDigits(tx.driverPhone);
                    const waDigits = phone ? toWhatsAppNumber(phone) : null;
                    const isUnnamed = isPlaceholderDriverName(tx.driverName);

                    return (
                      <tr key={tx.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-3 px-3.5 text-center font-mono-num text-slate-500 align-top">
                          {rowNum}
                        </td>
                        <td className="py-3 px-3.5 font-mono-num text-slate-700 align-top whitespace-nowrap">
                          {formatDisplayDateTime(tx.gateInTime || tx.suratJalanDate || tx.createdAt)}
                        </td>
                        <td className="py-3 px-3.5 align-top">
                          <div
                            className={`text-[13px] ${
                              isUnnamed ? 'italic text-slate-400' : 'font-bold text-slate-900'
                            }`}
                          >
                            {isUnnamed ? 'Driver Belum Bernama' : tx.driverName}
                          </div>
                          {tx.driverIdNumber && !isGeneratedPlaceholderId(tx.driverIdNumber) && (
                            <div className="text-[11px] text-slate-500 font-mono-num mt-0.5">
                              SIM/KTP: {tx.driverIdNumber}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3.5 align-top whitespace-nowrap">
                          {phone ? (
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono-num font-bold text-slate-900 text-[13px]">
                                {phone}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopyPhone(`tx-${tx.id}`, phone)}
                                className="p-1 rounded text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                                title="Salin nomor handphone"
                                aria-label={`Salin nomor ${tx.driverName}`}
                              >
                                {copiedKey === `tx-${tx.id}` ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400 italic">
                              Belum diisi di Posko
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3.5 align-top whitespace-nowrap">
                          <div className="font-mono-num font-bold text-amber-900">
                            {formatDisplayTicketNumber(tx.ticketNumber)}
                          </div>
                          <div className="text-[11px] font-mono-num font-semibold text-slate-700 mt-0.5">
                            {tx.vehiclePlate || '-'}
                          </div>
                        </td>
                        <td className="py-3 px-3.5 align-top">
                          <div
                            className="font-medium text-slate-800 max-w-[220px] truncate"
                            title={tx.supplierName || '-'}
                          >
                            {tx.supplierName || '-'}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {tx.transporterName || '-'} ·{' '}
                            <span className="font-mono-num">{tx.poNumber || '-'}</span>
                          </div>
                        </td>
                        <td className="py-3 px-3.5 align-top whitespace-nowrap font-semibold text-slate-700">
                          {tx.status}
                        </td>
                        <td className="py-3 px-3.5 text-right align-top whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {waDigits && (
                              <a
                                href={`https://wa.me/${waDigits}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 transition-colors whitespace-nowrap shrink-0"
                                title={`Hubungi ${tx.driverName} via WhatsApp`}
                              >
                                <MessageCircle className="w-3 h-3" />
                                <span>WA</span>
                              </a>
                            )}
                            {phone && (
                              <a
                                href={`tel:${phone.replace(/[^0-9+]/g, '')}`}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 transition-colors whitespace-nowrap shrink-0"
                                title={`Telepon ${tx.driverName}`}
                              >
                                <Phone className="w-3 h-3" />
                                <span>Telp</span>
                              </a>
                            )}
                            {canEditTransactions && onUpdateTransaction && (
                              <button
                                type="button"
                                onClick={() => handleOpenEditTx(tx)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                                title="Edit / lengkapi nama atau nomor HP driver"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>Edit</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-100 border-b border-slate-300 text-slate-700 text-[11px] font-bold">
                  <th className="py-3 px-3.5 text-center w-12">No</th>
                  <th className="py-3 px-3.5 whitespace-nowrap">Nama Driver</th>
                  <th className="py-3 px-3.5 whitespace-nowrap">No. Handphone / WhatsApp</th>
                  <th className="py-3 px-3.5 whitespace-nowrap">Nopol &amp; Transporter</th>
                  <th className="py-3 px-3.5 whitespace-nowrap">Supplier / PO Terkait</th>
                  <th className="py-3 px-3.5 text-right whitespace-nowrap">Total Rit</th>
                  <th className="py-3 px-3.5 whitespace-nowrap">Terakhir Masuk Posko</th>
                  <th className="py-3 px-3.5 text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredDrivers.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 px-4 text-center">
                      <div className="flex flex-col items-center justify-center gap-2 max-w-md mx-auto">
                        <Users className="w-8 h-8 text-slate-400" />
                        <p className="text-sm font-bold text-slate-800">
                          {driverRecords.length === 0
                            ? 'Belum Ada Data Driver Terdaftar'
                            : 'Tidak Ada Data Kontak Driver Yang Cocok'}
                        </p>
                        <p className="text-xs text-slate-500">
                          {driverRecords.length === 0
                            ? 'Data nama driver dan nomor handphone akan otomatis terkumpul di sini setelah ada input registrasi awal di Pos Security.'
                            : 'Coba ubah kata kunci pencarian atau reset filter untuk melihat seluruh daftar kontak driver.'}
                        </p>
                        {isFilterActive && (
                          <button
                            type="button"
                            onClick={handleResetFilters}
                            className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-600 text-slate-950 transition-colors cursor-pointer"
                          >
                            <FilterX className="w-3.5 h-3.5" />
                            <span>Reset Semua Filter</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ) : (
                  paginatedDrivers.map((driver, idx) => {
                    const rowNum = startIndex + idx + 1;
                    const waDigits = driver.primaryPhone ? toWhatsAppNumber(driver.primaryPhone) : null;
                    const isExpanded = expandedDriverKey === driver.key;

                    return (
                      <React.Fragment key={driver.key}>
                        <tr className="hover:bg-slate-50 transition-colors">
                          <td className="py-3 px-3.5 text-center font-mono-num text-slate-500 align-top">
                            {rowNum}
                          </td>

                          <td className="py-3 px-3.5 align-top">
                            <div
                              className={`text-[13px] ${
                                driver.isPlaceholderName
                                  ? 'italic text-slate-400'
                                  : 'font-bold text-slate-900'
                              }`}
                            >
                              {driver.driverName}
                            </div>
                            {driver.driverIdNumber && !isGeneratedPlaceholderId(driver.driverIdNumber) && (
                              <div className="text-[11px] text-slate-500 font-mono-num mt-0.5">
                                SIM/KTP: {driver.driverIdNumber}
                              </div>
                            )}
                          </td>

                          <td className="py-3 px-3.5 align-top whitespace-nowrap">
                            {driver.primaryPhone ? (
                              <div className="space-y-1">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-mono-num font-bold text-slate-900 text-[13px]">
                                    {driver.primaryPhone}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleCopyPhone(driver.key, driver.primaryPhone)}
                                    className="p-1 rounded text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                                    title="Salin nomor handphone"
                                    aria-label={`Salin nomor ${driver.driverName}`}
                                  >
                                    {copiedKey === driver.key ? (
                                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                                    ) : (
                                      <Copy className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                </div>
                                {driver.alternatePhones.length > 0 && (
                                  <div className="text-[11px] text-slate-500 font-mono-num">
                                    Alt: {driver.alternatePhones.join(' · ')}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400 italic">
                                Belum diisi di Posko
                              </span>
                            )}
                          </td>

                          <td className="py-3 px-3.5 align-top">
                            <div className="font-mono-num font-semibold text-slate-800">
                              {driver.vehiclePlates.join(', ') || '-'}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5 max-w-[220px] truncate" title={driver.transporters.join(', ')}>
                              {driver.transporters.join(' · ') || '-'}
                            </div>
                          </td>

                          <td className="py-3 px-3.5 align-top">
                            <div className="font-medium text-slate-800 max-w-[220px] truncate" title={driver.suppliers.join(', ')}>
                              {driver.suppliers.join(', ') || '-'}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono-num mt-0.5">
                              PO: {driver.poNumbers.join(' · ') || '-'}
                            </div>
                          </td>

                          <td className="py-3 px-3.5 text-right font-mono-num font-bold text-slate-900 align-top whitespace-nowrap">
                            {driver.totalTrips} Rit
                          </td>

                          <td className="py-3 px-3.5 font-mono-num text-slate-600 align-top whitespace-nowrap">
                            {formatDisplayDateTime(driver.lastGateInIso)}
                          </td>

                          <td className="py-3 px-3.5 text-right align-top whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {waDigits && (
                                <a
                                  href={`https://wa.me/${waDigits}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 transition-colors whitespace-nowrap shrink-0"
                                  title={`Hubungi ${driver.driverName} via WhatsApp`}
                                >
                                  <MessageCircle className="w-3 h-3" />
                                  <span>WA</span>
                                </a>
                              )}

                              {driver.primaryPhone && (
                                <a
                                  href={`tel:${driver.primaryPhone.replace(/[^0-9+]/g, '')}`}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 transition-colors whitespace-nowrap shrink-0"
                                  title={`Telepon ${driver.driverName}`}
                                >
                                  <Phone className="w-3 h-3" />
                                  <span>Telp</span>
                                </a>
                              )}

                              {canEditTransactions && onUpdateTransaction && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenEdit(driver)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                                  title="Edit / lengkapi nama atau nomor HP driver"
                                >
                                  <Pencil className="w-3 h-3" />
                                  <span>Edit</span>
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedDriverKey((prev) =>
                                    prev === driver.key ? null : driver.key
                                  )
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                                title="Lihat riwayat kedatangan driver ini"
                              >
                                <span>Riwayat</span>
                                {isExpanded ? (
                                  <ChevronUp className="w-3 h-3" />
                                ) : (
                                  <ChevronDown className="w-3 h-3" />
                                )}
                              </button>
                            </div>
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr className="bg-slate-50/90">
                            <td colSpan={8} className="px-4 py-3 border-b border-slate-200">
                              <div className="text-[11px] font-bold text-slate-700 mb-2 flex items-center gap-1.5">
                                <Truck className="w-3.5 h-3.5 text-amber-600" />
                                <span>
                                  Riwayat Registrasi Pos Security — {driver.driverName} ({driver.totalTrips} Kedatangan)
                                </span>
                              </div>
                              <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                                <table className="w-full text-left text-[11px] border-collapse">
                                  <thead>
                                    <tr className="bg-slate-100 border-b border-slate-200 text-slate-600">
                                      <th className="py-2 px-3">Tgl Masuk Posko</th>
                                      <th className="py-2 px-3">No. Tiket</th>
                                      <th className="py-2 px-3">Nopol</th>
                                      <th className="py-2 px-3">No. HP Tercatat</th>
                                      <th className="py-2 px-3">Transporter</th>
                                      <th className="py-2 px-3">Supplier / PO</th>
                                      <th className="py-2 px-3">Status</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100 font-mono-num">
                                    {driver.trips.map((trip) => (
                                      <tr key={trip.id} className="hover:bg-slate-50">
                                        <td className="py-1.5 px-3 whitespace-nowrap text-slate-700">
                                          {formatDisplayDateTime(
                                            trip.gateInTime || trip.suratJalanDate || trip.createdAt
                                          )}
                                        </td>
                                        <td className="py-1.5 px-3 whitespace-nowrap font-bold text-amber-900">
                                          {formatDisplayTicketNumber(trip.ticketNumber)}
                                        </td>
                                        <td className="py-1.5 px-3 whitespace-nowrap font-semibold text-slate-900">
                                          {trip.vehiclePlate}
                                        </td>
                                        <td className="py-1.5 px-3 whitespace-nowrap text-slate-800">
                                          {normalizePhoneDigits(trip.driverPhone) || '-'}
                                        </td>
                                        <td className="py-1.5 px-3 font-sans text-slate-700">
                                          {trip.transporterName || '-'}
                                        </td>
                                        <td className="py-1.5 px-3 font-sans text-slate-700">
                                          {trip.supplierName} · <span className="font-mono-num">{trip.poNumber}</span>
                                        </td>
                                        <td className="py-1.5 px-3 whitespace-nowrap font-sans font-semibold text-slate-700">
                                          {trip.status}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          )}
        </div>

        {/* Pagination Footer */}
        {activeTotalCount > 0 && (
          <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600">
            <div className="font-mono-num">
              Menampilkan{' '}
              <strong className="text-slate-900">
                {startIndex + 1}–{Math.min(startIndex + PAGE_SIZE, activeTotalCount)}
              </strong>{' '}
              dari <strong className="text-slate-900">{activeTotalCount}</strong>{' '}
              {viewMode === 'ALL_ARRIVALS' ? 'kedatangan (rit)' : 'driver unik'}
            </div>

            {totalPages > 1 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={safePage <= 1}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Prev</span>
                </button>
                <span className="px-2 font-mono-num font-bold text-slate-800">
                  {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={safePage >= totalPages}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Edit Driver Contact Modal */}
      {(editingDriver || editingTxDirect) && (() => {
        const modalTx = editingTxDirect || editingDriver!.latestTx;
        const closeModal = () => {
          setEditingDriver(null);
          setEditingTxDirect(null);
        };
        return (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={closeModal}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-driver-modal-title"
            className="w-full max-w-md rounded-xl bg-white border border-slate-300 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h3 id="edit-driver-modal-title" className="text-sm font-bold text-slate-900">
                  Edit Kontak Driver
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5 font-mono-num">
                  Tiket: {formatDisplayTicketNumber(modalTx.ticketNumber)} · {modalTx.vehiclePlate}
                </p>
              </div>
              <button
                type="button"
                onClick={closeModal}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 cursor-pointer"
                aria-label="Tutup modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="p-5 space-y-4">
              {editError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800">
                  {editError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-800 mb-1">
                  Nama Driver *
                </label>
                <input
                  type="text"
                  value={editForm.driverName}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, driverName: e.target.value }))}
                  placeholder="Nama lengkap driver"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-800 mb-1">
                  No. Handphone / WhatsApp
                </label>
                <input
                  type="text"
                  value={editForm.driverPhone}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, driverPhone: e.target.value }))}
                  placeholder="Contoh: 081234567890"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white text-slate-900 font-mono-num focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-800 mb-1">
                  No. SIM / KTP (Opsional)
                </label>
                <input
                  type="text"
                  value={editForm.driverIdNumber}
                  onChange={(e) =>
                    setEditForm((prev) => ({ ...prev, driverIdNumber: e.target.value }))
                  }
                  placeholder="Nomor SIM B2 / KTP driver"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white text-slate-900 font-mono-num focus:outline-none focus:border-amber-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={closeModal}
                  className="px-4 py-2 rounded-lg text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-amber-500 hover:bg-amber-600 text-slate-950 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Simpan Kontak</span>
                </button>
              </div>
            </form>
          </div>
        </div>
        );
      })()}
    </div>
  );
};
