import React, { useState, useMemo, useEffect } from 'react';
import {
  Flame,
  Plus,
  Download,
  Search,
  Pencil,
  Trash2,
  X,
  Save,
  Calendar,
  Clock,
  Warehouse,
  Scale,
  TrendingDown,
  PackageCheck,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Building2,
  AlertTriangle,
  BarChart3,
  History,
  CalendarRange,
  SlidersHorizontal,
  CheckCircle2,
  Layers,
  ClipboardPaste,
  FileSpreadsheet,
  Copy,
  Check,
} from 'lucide-react';
import {
  CoalOutgoingRecord,
  CoalTransaction,
  PurchaseOrder,
} from '../types/coal';
import { downloadCsvFile } from '../utils/csvUtils';
import {
  OutgoingPasteFormatMode,
  OutgoingPasteDefaults,
  STANDARD_11_HEADERS,
  COMPACT_8_HEADERS,
  buildExcelSampleTsv,
  parseOutgoingPasteText,
} from '../utils/coalOutgoingPasteUtils';

interface CoalOutgoingOperationalProps {
  records: CoalOutgoingRecord[];
  transactions: CoalTransaction[];
  purchaseOrders: PurchaseOrder[];
  onAddRecord: (record: Omit<CoalOutgoingRecord, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onAddRecordsBatch?: (records: Omit<CoalOutgoingRecord, 'id' | 'createdAt' | 'updatedAt'>[]) => void;
  onUpdateRecord: (record: CoalOutgoingRecord) => void;
  onDeleteRecord: (id: string) => void;
}

const PRESET_TARGET_STOCK_BALANCE_KG = 40214;
const MAX_PERIOD_SPLIT_DAYS = 366;

const getTodayLocalDateStr = (): string => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const getNowLocalTimeStr = (): string => {
  const now = new Date();
  const h = String(now.getHours()).padStart(2, '0');
  const m = String(now.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
};

const formatDisplayDate = (dateStr?: string): string => {
  if (!dateStr) return '-';
  const parts = dateStr.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return dateStr;
};

const parseLocalYmdDate = (ymd?: string): Date | null => {
  if (!ymd) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!match) return null;
  const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(d.getTime()) ? null : d;
};

const formatLocalYmd = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const countDaysInclusive = (startYmd?: string, endYmd?: string): number => {
  const start = parseLocalYmdDate(startYmd);
  const end = parseLocalYmdDate(endYmd);
  if (!start || !end) return 0;
  const diffMs = end.getTime() - start.getTime();
  if (diffMs < 0) return 0;
  return Math.round(diffMs / 86400000) + 1;
};

const enumerateDatesInRange = (startYmd: string, endYmd: string): string[] => {
  const start = parseLocalYmdDate(startYmd);
  const end = parseLocalYmdDate(endYmd);
  if (!start || !end || end < start) return [];
  const totalDays = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
  if (totalDays <= 0 || totalDays > MAX_PERIOD_SPLIT_DAYS) return [];
  const dates: string[] = [];
  const cursor = new Date(start);
  for (let i = 0; i < totalDays; i++) {
    dates.push(formatLocalYmd(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return dates;
};

const distributeQuantityAcrossDays = (totalKg: number, dayCount: number): number[] => {
  const roundedTotal = Math.max(0, Math.round(totalKg));
  if (dayCount <= 0) return [];
  const base = Math.floor(roundedTotal / dayCount);
  const remainder = roundedTotal - base * dayCount;
  const split: number[] = [];
  for (let i = 0; i < dayCount; i++) {
    // Sebar sisa pembulatan (+1 Kg) pada hari-hari terakhir agar total persis 100% sama
    const extra = i >= dayCount - remainder ? 1 : 0;
    split.push(base + extra);
  }
  return split;
};

const DEFAULT_UNITS = [
  'Boiler FBC 1',
  'Boiler FBC 2',
];

const INDONESIAN_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const normalizeBoilerUnitName = (raw?: string): string => {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (/^boiler\s*(?:fbc\s*)?1$/i.test(trimmed)) return 'Boiler FBC 1';
  if (/^boiler\s*(?:fbc\s*)?2$/i.test(trimmed)) return 'Boiler FBC 2';
  return trimmed;
};

const classifyBoilerBucket = (raw?: string): 'FBC_1' | 'FBC_2' | 'OTHER' => {
  const normalized = normalizeBoilerUnitName(raw);
  if (normalized === 'Boiler FBC 1') return 'FBC_1';
  if (normalized === 'Boiler FBC 2') return 'FBC_2';
  return 'OTHER';
};

const getIsoWeekInfo = (date: Date) => {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const dayNum = d.getDay() || 7; // Mon=1 .. Sun=7
  // Monday of this ISO week
  const monday = new Date(d);
  monday.setDate(d.getDate() - (dayNum - 1));
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);

  // Thursday determines ISO week-year
  const thursday = new Date(monday);
  thursday.setDate(monday.getDate() + 3);
  const isoYear = thursday.getFullYear();
  const firstJan = new Date(isoYear, 0, 1);
  const firstJanDay = firstJan.getDay() || 7;
  const firstMonday = new Date(firstJan);
  firstMonday.setDate(firstJan.getDate() - (firstJanDay - 1) + (firstJanDay <= 4 ? 0 : 7));
  const weekNo = Math.floor((monday.getTime() - firstMonday.getTime()) / (7 * 86400000)) + 1;

  const pad = (n: number) => String(n).padStart(2, '0');
  const rangeLabel = `${pad(monday.getDate())}/${pad(monday.getMonth() + 1)} – ${pad(sunday.getDate())}/${pad(sunday.getMonth() + 1)}/${sunday.getFullYear()}`;
  return {
    isoYear,
    weekNo,
    key: `${isoYear}-W${pad(weekNo)}`,
    label: `Minggu ${weekNo} (${isoYear})`,
    rangeLabel,
  };
};

const DEFAULT_EQUIPMENTS = [
  'Wheel Loader',
  'Belt Conveyor',
  'Dump Truck Internal',
  'Excavator',
];

interface OutgoingFormState {
  dateMode: 'DAILY' | 'PERIOD' | 'EXCEL_PASTE';
  periodSaveMode: 'SPLIT_DAILY' | 'SINGLE_SUMMARY';
  date: string;
  periodStartDate: string;
  periodEndDate: string;
  time: string;
  shift: 'SHIFT 1' | 'SHIFT 2' | 'SHIFT 3' | 'ALL SHIFT';
  destinationUnit: string;
  sourceStockpile: string;
  quantityKg: string;
  matchStockBalance: boolean;
  targetEndingStockKg: string;
  equipmentUsed: string;
  operatorName: string;
  supervisorName: string;
  notes: string;
}

export const CoalOutgoingOperational: React.FC<CoalOutgoingOperationalProps> = ({
  records,
  transactions,
  purchaseOrders,
  onAddRecord,
  onAddRecordsBatch,
  onUpdateRecord,
  onDeleteRecord,
}) => {
  const todayStr = getTodayLocalDateStr();

  // Scope & top-level filters
  const [dateScope, setDateScope] = useState<'ALL' | 'TODAY' | 'PERIOD'>('ALL');
  const [filterPeriodStart, setFilterPeriodStart] = useState<string>('');
  const [filterPeriodEnd, setFilterPeriodEnd] = useState<string>(todayStr);
  const [shiftFilter, setShiftFilter] = useState<'ALL' | 'SHIFT 1' | 'SHIFT 2' | 'SHIFT 3' | 'ALL SHIFT'>('ALL');
  const [lastSingleShift, setLastSingleShift] = useState<'SHIFT 1' | 'SHIFT 2' | 'SHIFT 3'>('SHIFT 1');
  const [unitFilter, setUnitFilter] = useState<string>('');

  // Per-column header search filters
  const [colDate, setColDate] = useState('');
  const [colUnit, setColUnit] = useState('');
  const [colStockpile, setColStockpile] = useState('');
  const [colQtyKg, setColQtyKg] = useState('');
  const [colQtyTon, setColQtyTon] = useState('');
  const [colEquipment, setColEquipment] = useState('');
  const [colOperator, setColOperator] = useState('');
  const [colNotes, setColNotes] = useState('');

  // Pagination (5 per page)
  const PAGE_SIZE = 5;
  const [currentPage, setCurrentPage] = useState<number>(1);

  const RECAP_PAGE_SIZE = 5;
  const [recapCurrentPage, setRecapCurrentPage] = useState<number>(1);

  const [recapPeriod, setRecapPeriod] = useState<'MINGGUAN' | 'BULANAN' | 'TAHUNAN'>('MINGGUAN');

  useEffect(() => {
    setRecapCurrentPage(1);
  }, [recapPeriod]);

  // Modal states
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<CoalOutgoingRecord | null>(null);
  const [deletingRecord, setDeletingRecord] = useState<CoalOutgoingRecord | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Excel Copy-Paste Batch states (sub-item inside Input Pengeluaran modal)
  const [pasteFormatMode, setPasteFormatMode] = useState<OutgoingPasteFormatMode>('STANDARD_11');
  const [pasteRawText, setPasteRawText] = useState('');
  const [pasteDefaults, setPasteDefaults] = useState<OutgoingPasteDefaults>({
    defaultTime: '08:00',
    defaultShift: 'SHIFT 1',
    defaultStockpile: 'Coal Storage',
    defaultEquipment: 'Wheel Loader',
    defaultOperator: '',
  });
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [copiedPasteHeader, setCopiedPasteHeader] = useState(false);
  const [formState, setFormState] = useState<OutgoingFormState>({
    dateMode: 'DAILY',
    periodSaveMode: 'SPLIT_DAILY',
    date: todayStr,
    periodStartDate: todayStr,
    periodEndDate: todayStr,
    time: getNowLocalTimeStr(),
    shift: 'SHIFT 1',
    destinationUnit: 'Boiler FBC 1',
    sourceStockpile: 'Coal Storage',
    quantityKg: '',
    matchStockBalance: false,
    targetEndingStockKg: String(PRESET_TARGET_STOCK_BALANCE_KG),
    equipmentUsed: 'Wheel Loader',
    operatorName: '',
    supervisorName: '',
    notes: '',
  });

  // Tanggal penerimaan paling awal (untuk saran rentang periode otomatis)
  const earliestIncomingDateStr = useMemo(() => {
    const validDates: string[] = [];
    transactions
      .filter((t) => t.status === 'COMPLETED')
      .forEach((t) => {
        const raw = t.weighOutTime || t.gateOutTime || t.gateInTime || t.suratJalanDate;
        if (!raw) return;
        const parsed = new Date(raw);
        if (!Number.isNaN(parsed.getTime())) {
          validDates.push(formatLocalYmd(parsed));
        } else if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
          validDates.push(raw.slice(0, 10));
        }
      });
    if (validDates.length === 0) return '';
    validDates.sort();
    return validDates[0];
  }, [transactions]);

  // Dynamic stockpile suggestions from POs, transactions, and existing outgoing records
  const stockpileSuggestions = useMemo(() => {
    const set = new Set<string>(['Coal Storage', 'Stockpile Utama', 'Stockpile A', 'Stockpile B']);
    const addNormalized = (raw?: string) => {
      const trimmed = raw?.trim();
      if (!trimmed) return;
      if (/^dome\s*1$/i.test(trimmed)) {
        set.add('Coal Storage');
      } else {
        set.add(trimmed);
      }
    };
    purchaseOrders.forEach((po) => {
      addNormalized(po.destinationStockpile);
    });
    transactions.forEach((tx) => {
      addNormalized(tx.unloadingStockpile);
      addNormalized(tx.assignedStockpile);
    });
    records.forEach((r) => {
      addNormalized(r.sourceStockpile);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [purchaseOrders, transactions, records]);

  // Dropdown unit options: Boiler FBC 1 & Boiler FBC 2 di atas, tetap menjaga unit lama jika ada di riwayat
  const unitSuggestions = useMemo(() => {
    const ordered: string[] = [...DEFAULT_UNITS];
    const seen = new Set<string>(DEFAULT_UNITS);
    records.forEach((r) => {
      const unit = normalizeBoilerUnitName(r.destinationUnit);
      if (unit && !seen.has(unit)) {
        seen.add(unit);
        ordered.push(unit);
      }
    });
    const currentUnit = normalizeBoilerUnitName(formState.destinationUnit);
    if (currentUnit && !seen.has(currentUnit)) {
      ordered.push(currentUnit);
    }
    return ordered;
  }, [records, formState.destinationUnit]);

  // Rekap Pengeluaran Periodik (Mingguan / Bulanan / Tahunan) khusus Boiler FBC 1 & Boiler FBC 2
  const periodicBoilerRecap = useMemo(() => {
    const now = new Date();
    const currentWeekKey = getIsoWeekInfo(now).key;
    const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const currentYearKey = String(now.getFullYear());

    interface RecapBucket {
      key: string;
      label: string;
      shortLabel: string;
      subLabel: string;
      isCurrent: boolean;
      fbc1Kg: number;
      fbc1Count: number;
      fbc2Kg: number;
      fbc2Count: number;
      otherKg: number;
      otherCount: number;
      totalKg: number;
      totalCount: number;
    }

    const map = new Map<string, RecapBucket>();

    records.forEach((r) => {
      if (!r.date) return;
      const parts = r.date.split('-').map(Number);
      if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return;
      const recDate = new Date(parts[0], parts[1] - 1, parts[2]);
      if (Number.isNaN(recDate.getTime())) return;

      let key = '';
      let label = '';
      let shortLabel = '';
      let subLabel = '';
      let isCurrent = false;

      if (recapPeriod === 'MINGGUAN') {
        const wk = getIsoWeekInfo(recDate);
        key = wk.key;
        label = wk.label;
        shortLabel = `M${wk.weekNo} '${String(wk.isoYear).slice(-2)}`;
        subLabel = wk.rangeLabel;
        isCurrent = wk.key === currentWeekKey;
      } else if (recapPeriod === 'BULANAN') {
        const y = recDate.getFullYear();
        const m = recDate.getMonth();
        key = `${y}-${String(m + 1).padStart(2, '0')}`;
        label = `${INDONESIAN_MONTHS[m]} ${y}`;
        shortLabel = `${INDONESIAN_MONTHS[m].slice(0, 3)} ${y}`;
        subLabel = `01/${String(m + 1).padStart(2, '0')} – ${String(new Date(y, m + 1, 0).getDate()).padStart(2, '0')}/${String(m + 1).padStart(2, '0')}/${y}`;
        isCurrent = key === currentMonthKey;
      } else {
        const y = recDate.getFullYear();
        key = String(y);
        label = `Tahun ${y}`;
        shortLabel = String(y);
        subLabel = `Januari – Desember ${y}`;
        isCurrent = key === currentYearKey;
      }

      const existing = map.get(key) || {
        key,
        label,
        shortLabel,
        subLabel,
        isCurrent,
        fbc1Kg: 0,
        fbc1Count: 0,
        fbc2Kg: 0,
        fbc2Count: 0,
        otherKg: 0,
        otherCount: 0,
        totalKg: 0,
        totalCount: 0,
      };

      const kg = Number(r.quantityKg) || 0;
      const bucketType = classifyBoilerBucket(r.destinationUnit);
      if (bucketType === 'FBC_1') {
        existing.fbc1Kg += kg;
        existing.fbc1Count += 1;
      } else if (bucketType === 'FBC_2') {
        existing.fbc2Kg += kg;
        existing.fbc2Count += 1;
      } else {
        existing.otherKg += kg;
        existing.otherCount += 1;
      }
      existing.totalKg += kg;
      existing.totalCount += 1;
      map.set(key, existing);
    });

    const rows = Array.from(map.values()).sort((a, b) => b.key.localeCompare(a.key));
    const chartRows = [...rows].reverse(); // Kronologis kiri ke kanan untuk grafik
    const totalFbc1Kg = rows.reduce((s, r) => s + r.fbc1Kg, 0);
    const totalFbc1Count = rows.reduce((s, r) => s + r.fbc1Count, 0);
    const totalFbc2Kg = rows.reduce((s, r) => s + r.fbc2Kg, 0);
    const totalFbc2Count = rows.reduce((s, r) => s + r.fbc2Count, 0);
    const totalOtherKg = rows.reduce((s, r) => s + r.otherKg, 0);
    const totalOtherCount = rows.reduce((s, r) => s + r.otherCount, 0);
    const grandTotalKg = rows.reduce((s, r) => s + r.totalKg, 0);
    const grandTotalCount = rows.reduce((s, r) => s + r.totalCount, 0);

    const rawMaxBoilerTons = chartRows.reduce(
      (max, r) => Math.max(max, r.fbc1Kg / 1000, r.fbc2Kg / 1000),
      0
    );
    const computeNiceMax = (val: number): number => {
      if (val <= 0) return 100;
      const magnitude = Math.pow(10, Math.floor(Math.log10(val)));
      const normalized = val / magnitude;
      let niceFactor = 10;
      if (normalized <= 1.2) niceFactor = 1.2;
      else if (normalized <= 1.5) niceFactor = 1.5;
      else if (normalized <= 2) niceFactor = 2;
      else if (normalized <= 2.5) niceFactor = 2.5;
      else if (normalized <= 3) niceFactor = 3;
      else if (normalized <= 4) niceFactor = 4;
      else if (normalized <= 5) niceFactor = 5;
      else if (normalized <= 6) niceFactor = 6;
      else if (normalized <= 8) niceFactor = 8;
      return Math.ceil(niceFactor * magnitude);
    };
    const chartMaxTons = computeNiceMax(rawMaxBoilerTons);

    return {
      rows,
      chartRows,
      chartMaxTons,
      totalFbc1Kg,
      totalFbc1Count,
      totalFbc2Kg,
      totalFbc2Count,
      totalOtherKg,
      totalOtherCount,
      grandTotalKg,
      grandTotalCount,
      hasOtherUnits: totalOtherKg > 0,
      avgTotalPerPeriodKg: rows.length > 0 ? grandTotalKg / rows.length : 0,
      fbc1SharePct: grandTotalKg > 0 ? (totalFbc1Kg / grandTotalKg) * 100 : 0,
      fbc2SharePct: grandTotalKg > 0 ? (totalFbc2Kg / grandTotalKg) * 100 : 0,
      fbcCombinedKg: totalFbc1Kg + totalFbc2Kg,
      fbcDiffKg: totalFbc1Kg - totalFbc2Kg,
    };
  }, [records, recapPeriod]);

  // KPI Metrics
  const kpiStats = useMemo(() => {
    const todayRecords = records.filter((r) => r.date === todayStr);
    const todayKg = todayRecords.reduce((acc, r) => acc + (Number(r.quantityKg) || 0), 0);
    const totalOutgoingKg = records.reduce((acc, r) => acc + (Number(r.quantityKg) || 0), 0);

    const totalIncomingKg = transactions
      .filter((t) => t.status === 'COMPLETED')
      .reduce((acc, t) => {
        if (typeof t.nettoWeight === 'number' && t.nettoWeight > 0) return acc + t.nettoWeight;
        if (typeof t.nettoTons === 'number' && t.nettoTons > 0) return acc + Math.round(t.nettoTons * 1000);
        return acc;
      }, 0);

    const estimatedStockBalanceKg = totalIncomingKg - totalOutgoingKg;

    return {
      todayCount: todayRecords.length,
      todayKg,
      todayTons: todayKg / 1000,
      totalCount: records.length,
      totalOutgoingKg,
      totalOutgoingTons: totalOutgoingKg / 1000,
      totalIncomingKg,
      totalIncomingTons: totalIncomingKg / 1000,
      estimatedStockBalanceKg,
      estimatedStockBalanceTons: estimatedStockBalanceKg / 1000,
    };
  }, [records, transactions, todayStr]);

  // Dropdown options for Unit Tujuan: selalu sediakan Boiler FBC 1 & Boiler FBC 2 (plus unit historis lain bila ada)
  const registeredUnitOptions = useMemo(() => {
    const map = new Map<string, number>();
    DEFAULT_UNITS.forEach((unit) => {
      map.set(unit, 0);
    });
    records.forEach((r) => {
      const unit = normalizeBoilerUnitName(r.destinationUnit);
      if (unit) map.set(unit, (map.get(unit) || 0) + 1);
    });
    const defaults = DEFAULT_UNITS.map((name) => ({
      name,
      count: map.get(name) || 0,
    }));
    const extras = Array.from(map.entries())
      .filter(([name]) => !DEFAULT_UNITS.includes(name))
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name, 'id'));
    return [...defaults, ...extras];
  }, [records]);

  const isAnyFilterActive = Boolean(
    dateScope !== 'ALL' ||
      shiftFilter !== 'ALL' ||
      unitFilter ||
      colDate.trim() ||
      colUnit.trim() ||
      colStockpile.trim() ||
      colQtyKg.trim() ||
      colQtyTon.trim() ||
      colEquipment.trim() ||
      colOperator.trim() ||
      colNotes.trim()
  );

  const handleResetAllFilters = () => {
    setDateScope('ALL');
    setFilterPeriodStart('');
    setFilterPeriodEnd(todayStr);
    setShiftFilter('ALL');
    setUnitFilter('');
    setColDate('');
    setColUnit('');
    setColStockpile('');
    setColQtyKg('');
    setColQtyTon('');
    setColEquipment('');
    setColOperator('');
    setColNotes('');
  };

  // Filtered & sorted records (newest first)
  const filteredRecords = useMemo(() => {
    return records
      .filter((r) => {
        if (dateScope === 'TODAY') {
          const recStart = r.periodStartDate || r.date;
          const recEnd = r.periodEndDate || r.date;
          if (!(recStart <= todayStr && recEnd >= todayStr)) return false;
        } else if (dateScope === 'PERIOD') {
          const recStart = r.periodStartDate || r.date;
          const recEnd = r.periodEndDate || r.date;
          if (filterPeriodStart && recEnd < filterPeriodStart) return false;
          if (filterPeriodEnd && recStart > filterPeriodEnd) return false;
        }
        if (shiftFilter !== 'ALL' && r.shift !== shiftFilter) return false;
        if (unitFilter && normalizeBoilerUnitName(r.destinationUnit) !== unitFilter) return false;

        if (colDate.trim()) {
          const q = colDate.toLowerCase().trim();
          const disp = `${formatDisplayDate(r.date)} ${r.date} ${formatDisplayDate(r.periodStartDate)} ${formatDisplayDate(r.periodEndDate)} ${r.time || ''}`.toLowerCase();
          if (!disp.includes(q)) return false;
        }
        if (colUnit.trim()) {
          const q = colUnit.toLowerCase().trim();
          if (!(r.destinationUnit || '').toLowerCase().includes(q)) return false;
        }
        if (colStockpile.trim()) {
          const q = colStockpile.toLowerCase().trim();
          if (!(r.sourceStockpile || '').toLowerCase().includes(q)) return false;
        }
        if (colQtyKg.trim()) {
          const q = colQtyKg.toLowerCase().trim().replace(/\s+/g, '');
          const raw = String(r.quantityKg || 0);
          const fmt = (r.quantityKg || 0).toLocaleString('id-ID').toLowerCase();
          if (!raw.includes(q) && !fmt.includes(q)) return false;
        }
        if (colQtyTon.trim()) {
          const q = colQtyTon.toLowerCase().trim();
          const fmt = `${(r.quantityTons || 0).toFixed(2)} ton`;
          if (!fmt.includes(q)) return false;
        }
        if (colEquipment.trim()) {
          const q = colEquipment.toLowerCase().trim();
          if (!(r.equipmentUsed || '').toLowerCase().includes(q)) return false;
        }
        if (colOperator.trim()) {
          const q = colOperator.toLowerCase().trim();
          const combined = `${r.operatorName || ''} ${r.supervisorName || ''}`.toLowerCase();
          if (!combined.includes(q)) return false;
        }
        if (colNotes.trim()) {
          const q = colNotes.toLowerCase().trim();
          if (!(r.notes || '').toLowerCase().includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const keyA = `${a.date || ''}T${a.time || '00:00'}`;
        const keyB = `${b.date || ''}T${b.time || '00:00'}`;
        if (keyA !== keyB) return keyB.localeCompare(keyA);
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      });
  }, [
    records,
    dateScope,
    filterPeriodStart,
    filterPeriodEnd,
    todayStr,
    shiftFilter,
    unitFilter,
    colDate,
    colUnit,
    colStockpile,
    colQtyKg,
    colQtyTon,
    colEquipment,
    colOperator,
    colNotes,
  ]);

  const filteredTotalKg = useMemo(
    () => filteredRecords.reduce((acc, r) => acc + (Number(r.quantityKg) || 0), 0),
    [filteredRecords]
  );

  useEffect(() => {
    setCurrentPage(1);
  }, [
    dateScope,
    filterPeriodStart,
    filterPeriodEnd,
    shiftFilter,
    unitFilter,
    colDate,
    colUnit,
    colStockpile,
    colQtyKg,
    colQtyTon,
    colEquipment,
    colOperator,
    colNotes,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / PAGE_SIZE));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const startIndex = (safeCurrentPage - 1) * PAGE_SIZE;
  const endIndex = Math.min(startIndex + PAGE_SIZE, filteredRecords.length);
  const paginatedRecords = filteredRecords.slice(startIndex, endIndex);

  const recapTotalPages = Math.max(1, Math.ceil(periodicBoilerRecap.rows.length / RECAP_PAGE_SIZE));
  const safeRecapCurrentPage = Math.min(recapCurrentPage, recapTotalPages);
  const recapStartIndex = (safeRecapCurrentPage - 1) * RECAP_PAGE_SIZE;
  const recapEndIndex = Math.min(recapStartIndex + RECAP_PAGE_SIZE, periodicBoilerRecap.rows.length);
  const paginatedRecapRows = periodicBoilerRecap.rows.slice(recapStartIndex, recapEndIndex);

  const defaultPeriodStartDate = useMemo(() => {
    if (earliestIncomingDateStr && earliestIncomingDateStr <= todayStr) {
      return earliestIncomingDateStr;
    }
    return todayStr;
  }, [earliestIncomingDateStr, todayStr]);

  // Saldo stok dasar sebelum catatan yang sedang diinput/diedit
  const baseStockBalanceKg = useMemo(() => {
    if (editingRecord) {
      return kpiStats.estimatedStockBalanceKg + (Number(editingRecord.quantityKg) || 0);
    }
    return kpiStats.estimatedStockBalanceKg;
  }, [kpiStats.estimatedStockBalanceKg, editingRecord]);

  // Kalkulasi otomatis penyesuaian saldo akhir stok aktual
  const reconciliationPreview = useMemo(() => {
    if (!formState.matchStockBalance) return null;
    const trimmed = formState.targetEndingStockKg.trim();
    if (!trimmed) {
      return {
        isValid: false,
        targetKg: NaN,
        requiredOutgoingKg: 0,
        message: 'Masukkan target saldo akhir stok aktual (Kg).',
      };
    }
    const targetKg = Math.round(Number(trimmed));
    if (!Number.isFinite(targetKg) || targetKg < 0) {
      return {
        isValid: false,
        targetKg: NaN,
        requiredOutgoingKg: 0,
        message: 'Target saldo akhir stok harus berupa angka ≥ 0 Kg.',
      };
    }
    const requiredOutgoingKg = Math.round(baseStockBalanceKg - targetKg);
    if (requiredOutgoingKg <= 0) {
      return {
        isValid: false,
        targetKg,
        requiredOutgoingKg,
        message:
          requiredOutgoingKg === 0
            ? `Saldo stok sistem saat ini (${baseStockBalanceKg.toLocaleString('id-ID')} Kg) sudah tepat sama dengan target ${targetKg.toLocaleString('id-ID')} Kg.`
            : `Target saldo akhir (${targetKg.toLocaleString('id-ID')} Kg) melebihi saldo stok sistem saat ini (${baseStockBalanceKg.toLocaleString('id-ID')} Kg), sehingga tidak perlu penambahan pengeluaran.`,
      };
    }
    return {
      isValid: true,
      targetKg,
      requiredOutgoingKg,
      message: null,
    };
  }, [formState.matchStockBalance, formState.targetEndingStockKg, baseStockBalanceKg]);

  const periodDayCount = useMemo(() => {
    if (formState.dateMode !== 'PERIOD') return 1;
    return countDaysInclusive(formState.periodStartDate, formState.periodEndDate);
  }, [formState.dateMode, formState.periodStartDate, formState.periodEndDate]);

  const effectiveQuantityKg = useMemo(() => {
    if (formState.matchStockBalance) {
      return reconciliationPreview?.isValid ? reconciliationPreview.requiredOutgoingKg : 0;
    }
    const parsed = Number(formState.quantityKg);
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 0;
  }, [formState.matchStockBalance, formState.quantityKg, reconciliationPreview]);

  const projectedEndingStockKg = useMemo(
    () => Math.round(baseStockBalanceKg - effectiveQuantityKg),
    [baseStockBalanceKg, effectiveQuantityKg]
  );

  const openAddModal = (options?: { enableReconcile?: boolean }) => {
    const enableReconcile = Boolean(options?.enableReconcile);
    const todayNow = getTodayLocalDateStr();
    const defaultStart =
      earliestIncomingDateStr && earliestIncomingDateStr <= todayNow
        ? earliestIncomingDateStr
        : todayNow;
    const autoDiffKg = Math.round(kpiStats.estimatedStockBalanceKg - PRESET_TARGET_STOCK_BALANCE_KG);

    setEditingRecord(null);
    setFormError(null);
    setPasteError(null);
    setCopiedPasteHeader(false);
    setPasteDefaults((prev) => ({
      ...prev,
      defaultTime: prev.defaultTime || getNowLocalTimeStr(),
    }));
    setLastSingleShift('SHIFT 1');
    setFormState({
      dateMode: 'DAILY',
      periodSaveMode: 'SPLIT_DAILY',
      date: todayNow,
      periodStartDate: defaultStart,
      periodEndDate: todayNow,
      time: getNowLocalTimeStr(),
      shift: enableReconcile ? 'ALL SHIFT' : 'SHIFT 1',
      destinationUnit: 'Boiler FBC 1',
      sourceStockpile: 'Coal Storage',
      quantityKg: enableReconcile && autoDiffKg > 0 ? String(autoDiffKg) : '',
      matchStockBalance: enableReconcile,
      targetEndingStockKg: String(PRESET_TARGET_STOCK_BALANCE_KG),
      equipmentUsed: 'Wheel Loader',
      operatorName: '',
      supervisorName: '',
      notes: '',
    });
    setIsFormModalOpen(true);
  };

  const openEditModal = (rec: CoalOutgoingRecord) => {
    setEditingRecord(rec);
    setFormError(null);
    if (rec.shift === 'SHIFT 1' || rec.shift === 'SHIFT 2' || rec.shift === 'SHIFT 3') {
      setLastSingleShift(rec.shift);
    }
    const hasPeriod = Boolean(
      rec.periodStartDate && rec.periodEndDate && rec.periodStartDate !== rec.periodEndDate
    );
    setFormState({
      dateMode: hasPeriod ? 'PERIOD' : 'DAILY',
      periodSaveMode: 'SINGLE_SUMMARY',
      date: rec.date || getTodayLocalDateStr(),
      periodStartDate: rec.periodStartDate || rec.date || getTodayLocalDateStr(),
      periodEndDate: rec.periodEndDate || rec.date || getTodayLocalDateStr(),
      time: rec.time || '08:00',
      shift: rec.shift || 'SHIFT 1',
      destinationUnit: normalizeBoilerUnitName(rec.destinationUnit) || 'Boiler FBC 1',
      sourceStockpile: rec.sourceStockpile || '',
      quantityKg: rec.quantityKg > 0 ? String(rec.quantityKg) : '',
      matchStockBalance: Boolean(rec.isStockReconciliation),
      targetEndingStockKg:
        typeof rec.targetStockBalanceKg === 'number' && Number.isFinite(rec.targetStockBalanceKg)
          ? String(rec.targetStockBalanceKg)
          : String(PRESET_TARGET_STOCK_BALANCE_KG),
      equipmentUsed: rec.equipmentUsed || '',
      operatorName: rec.operatorName || '',
      supervisorName: rec.supervisorName || '',
      notes: rec.notes || '',
    });
    setIsFormModalOpen(true);
  };

  const handleToggleMatchStockBalance = (checked: boolean) => {
    setFormError(null);
    setFormState((prev) => {
      if (!checked) {
        return { ...prev, matchStockBalance: false };
      }
      const targetStr = prev.targetEndingStockKg.trim() || String(PRESET_TARGET_STOCK_BALANCE_KG);
      const targetNum = Math.round(Number(targetStr));
      const diff = Number.isFinite(targetNum) ? Math.round(baseStockBalanceKg - targetNum) : 0;
      return {
        ...prev,
        matchStockBalance: true,
        targetEndingStockKg: targetStr,
        quantityKg: diff > 0 ? String(diff) : '',
      };
    });
  };

  const handleTargetEndingStockChange = (nextVal: string) => {
    setFormState((prev) => {
      const targetNum = nextVal.trim() === '' ? NaN : Math.round(Number(nextVal));
      const diff =
        prev.matchStockBalance && Number.isFinite(targetNum) && targetNum >= 0
          ? Math.round(baseStockBalanceKg - targetNum)
          : 0;
      return {
        ...prev,
        targetEndingStockKg: nextVal,
        quantityKg: prev.matchStockBalance ? (diff > 0 ? String(diff) : '') : prev.quantityKg,
      };
    });
  };

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (formState.dateMode === 'EXCEL_PASTE') {
      handleSubmitBulkPaste();
      return;
    }

    if (formState.dateMode === 'DAILY') {
      if (!formState.date) {
        setFormError('Tanggal pengeluaran wajib diisi.');
        return;
      }
    } else {
      if (!formState.periodStartDate || !formState.periodEndDate) {
        setFormError('Tanggal awal dan tanggal akhir periode wajib diisi.');
        return;
      }
      if (formState.periodEndDate < formState.periodStartDate) {
        setFormError('Tanggal akhir periode tidak boleh lebih awal dari tanggal awal.');
        return;
      }
      const totalDays = countDaysInclusive(formState.periodStartDate, formState.periodEndDate);
      if (totalDays <= 0) {
        setFormError('Rentang tanggal periode tidak valid.');
        return;
      }
      if (!editingRecord && formState.periodSaveMode === 'SPLIT_DAILY' && totalDays > MAX_PERIOD_SPLIT_DAYS) {
        setFormError(`Mode Bagi Rata Per Hari maksimal ${MAX_PERIOD_SPLIT_DAYS} hari. Gunakan mode 1 Baris Rekap Periode untuk rentang lebih panjang.`);
        return;
      }
    }

    if (!formState.destinationUnit.trim()) {
      setFormError('Unit tujuan pemakaian/pengeluaran wajib diisi.');
      return;
    }
    if (!formState.sourceStockpile.trim()) {
      setFormError('Asal stockpile batubara wajib diisi.');
      return;
    }

    if (formState.matchStockBalance && (!reconciliationPreview || !reconciliationPreview.isValid)) {
      setFormError(
        reconciliationPreview?.message ||
          'Target saldo akhir stok tidak valid untuk menghitung pengeluaran otomatis.'
      );
      return;
    }

    const qtyKg = formState.matchStockBalance
      ? reconciliationPreview!.requiredOutgoingKg
      : Math.round(Number(formState.quantityKg));

    if (!Number.isFinite(qtyKg) || qtyKg <= 0) {
      setFormError('Qty pengeluaran (Kg) harus lebih besar dari 0.');
      return;
    }
    if (!formState.operatorName.trim()) {
      setFormError('Nama operator wajib diisi.');
      return;
    }

    const targetStockKg =
      formState.matchStockBalance && reconciliationPreview?.isValid
        ? reconciliationPreview.targetKg
        : undefined;

    const baseNoteText = formState.notes.trim();
    const periodLabel =
      formState.dateMode === 'PERIOD'
        ? `${formatDisplayDate(formState.periodStartDate)} s/d ${formatDisplayDate(formState.periodEndDate)}`
        : '';

    const buildFinalNote = (extraSuffix?: string): string | undefined => {
      const parts: string[] = [];
      if (baseNoteText) {
        parts.push(baseNoteText);
      } else if (formState.matchStockBalance && targetStockKg !== undefined) {
        parts.push(
          `Penyesuaian saldo akhir stok aktual ke ${targetStockKg.toLocaleString('id-ID')} Kg${
            periodLabel ? ` (Periode ${periodLabel})` : ''
          }`
        );
      } else if (periodLabel) {
        parts.push(`Pengeluaran periode ${periodLabel}`);
      }
      if (extraSuffix) {
        parts.push(extraSuffix);
      }
      return parts.length > 0 ? parts.join(' · ') : undefined;
    };

    const commonFields = {
      time: formState.time || getNowLocalTimeStr(),
      shift: formState.shift,
      destinationUnit: formState.destinationUnit.trim(),
      sourceStockpile: formState.sourceStockpile.trim(),
      equipmentUsed: formState.equipmentUsed.trim() || undefined,
      operatorName: formState.operatorName.trim(),
      supervisorName: formState.supervisorName.trim() || undefined,
      isStockReconciliation: formState.matchStockBalance || undefined,
      targetStockBalanceKg: targetStockKg,
    };

    if (editingRecord) {
      const isPeriod = formState.dateMode === 'PERIOD';
      onUpdateRecord({
        ...editingRecord,
        ...commonFields,
        date: isPeriod ? formState.periodEndDate : formState.date,
        periodStartDate: isPeriod ? formState.periodStartDate : undefined,
        periodEndDate: isPeriod ? formState.periodEndDate : undefined,
        quantityKg: qtyKg,
        quantityTons: Number((qtyKg / 1000).toFixed(3)),
        notes: buildFinalNote(),
        updatedAt: new Date().toISOString(),
      });
    } else if (formState.dateMode === 'PERIOD') {
      const dates = enumerateDatesInRange(formState.periodStartDate, formState.periodEndDate);
      if (formState.periodSaveMode === 'SPLIT_DAILY' && dates.length > 1) {
        if (qtyKg < dates.length) {
          setFormError(
            `Total Qty (${qtyKg.toLocaleString('id-ID')} Kg) lebih kecil dari jumlah hari (${dates.length} hari). Pilih mode "1 Baris Rekap Periode" atau perpendek rentang tanggal.`
          );
          return;
        }
        const dailySplits = distributeQuantityAcrossDays(qtyKg, dates.length);
        const batchPayloads: Omit<CoalOutgoingRecord, 'id' | 'createdAt' | 'updatedAt'>[] = dates.map(
          (dayStr, idx) => {
            const dayKg = dailySplits[idx];
            return {
              ...commonFields,
              date: dayStr,
              quantityKg: dayKg,
              quantityTons: Number((dayKg / 1000).toFixed(3)),
              notes: buildFinalNote(`Hari ke-${idx + 1}/${dates.length}`),
            };
          }
        );

        if (onAddRecordsBatch) {
          onAddRecordsBatch(batchPayloads);
        } else {
          batchPayloads.forEach((p) => onAddRecord(p));
        }
      } else {
        onAddRecord({
          ...commonFields,
          date: formState.periodEndDate,
          periodStartDate: formState.periodStartDate,
          periodEndDate: formState.periodEndDate,
          quantityKg: qtyKg,
          quantityTons: Number((qtyKg / 1000).toFixed(3)),
          notes: buildFinalNote(),
        });
      }
    } else {
      onAddRecord({
        ...commonFields,
        date: formState.date,
        quantityKg: qtyKg,
        quantityTons: Number((qtyKg / 1000).toFixed(3)),
        notes: buildFinalNote(),
      });
    }

    setIsFormModalOpen(false);
    setEditingRecord(null);
    setFormError(null);
  };

  const handleExportCsv = () => {
    const headers = [
      'Tanggal',
      'Jam',
      'Shift',
      'Unit Tujuan',
      'Asal Stockpile',
      'Qty Pengeluaran (Kg)',
      'Qty Pengeluaran (Ton)',
      'Alat / Armada',
      'Nama Operator',
      'Shift Leader',
      'Keterangan',
    ];

    const rows = filteredRecords.map((r) => [
      r.periodStartDate && r.periodEndDate && r.periodStartDate !== r.periodEndDate
        ? `${formatDisplayDate(r.periodStartDate)} - ${formatDisplayDate(r.periodEndDate)}`
        : formatDisplayDate(r.date),
      r.time || '',
      r.shift,
      r.destinationUnit,
      r.sourceStockpile,
      r.quantityKg,
      Number(r.quantityTons || 0).toFixed(2),
      r.equipmentUsed || '',
      r.operatorName,
      r.supervisorName || '',
      r.notes || '',
    ]);

    downloadCsvFile(
      `operasional_pengeluaran_batubara_${getTodayLocalDateStr()}.csv`,
      headers,
      rows
    );
  };

  const parsedPreviewTons =
    effectiveQuantityKg > 0
      ? (effectiveQuantityKg / 1000).toLocaleString('id-ID', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 3,
        })
      : '0,00';

  const parsedPasteResult = useMemo(
    () => parseOutgoingPasteText(pasteRawText, pasteFormatMode, pasteDefaults),
    [pasteRawText, pasteFormatMode, pasteDefaults]
  );

  const pasteProjectedBalanceKg = Math.round(
    kpiStats.estimatedStockBalanceKg - parsedPasteResult.totalValidKg
  );

  const handleCopyPasteHeaderToClipboard = async () => {
    const headers =
      pasteFormatMode === 'COMPACT_8' ? COMPACT_8_HEADERS : STANDARD_11_HEADERS;
    const tsvHeader = headers.join('\t');
    try {
      await navigator.clipboard.writeText(tsvHeader);
      setCopiedPasteHeader(true);
      setTimeout(() => setCopiedPasteHeader(false), 2000);
    } catch {
      setPasteError('Clipboard diblokir browser. Gunakan tombol "Unduh Template (.CSV)" sebagai gantinya.');
    }
  };

  const handleDownloadPasteTemplateCsv = () => {
    const headers =
      pasteFormatMode === 'COMPACT_8' ? COMPACT_8_HEADERS : STANDARD_11_HEADERS;
    const [y, m, d] = getTodayLocalDateStr().split('-');
    const displayDate = y && m && d ? `${d}/${m}/${y}` : '04/12/2026';

    const sampleRows =
      pasteFormatMode === 'COMPACT_8'
        ? [
            [
              displayDate,
              'SHIFT 1',
              'Boiler FBC 1',
              'Coal Storage',
              18500,
              'Wheel Loader',
              'Budi Santoso',
              'Feeding boiler shift pagi',
            ],
            [
              displayDate,
              'SHIFT 2',
              'Boiler FBC 2',
              'Coal Storage',
              16200,
              'Belt Conveyor',
              'Andi Wijaya',
              'Feeding boiler shift siang',
            ],
          ]
        : [
            [
              displayDate,
              '08:00',
              'SHIFT 1',
              'Boiler FBC 1',
              'Coal Storage',
              18500,
              '18.50',
              'Wheel Loader',
              'Budi Santoso',
              'Hendra',
              'Feeding boiler shift pagi',
            ],
            [
              displayDate,
              '16:00',
              'SHIFT 2',
              'Boiler FBC 2',
              'Coal Storage',
              16200,
              '16.20',
              'Belt Conveyor',
              'Andi Wijaya',
              'Hendra',
              'Feeding boiler shift siang',
            ],
          ];

    downloadCsvFile(
      `template_input_pengeluaran_${pasteFormatMode.toLowerCase()}.csv`,
      headers,
      sampleRows
    );
  };

  const handleInsertSamplePasteData = () => {
    setPasteError(null);
    setPasteRawText(buildExcelSampleTsv(pasteFormatMode, getTodayLocalDateStr()));
  };

  const handleRemovePasteRowByLineNo = (targetLineNo: number) => {
    const lines = pasteRawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const filteredLines = lines.filter((_, idx) => idx + 1 !== targetLineNo);
    setPasteRawText(filteredLines.join('\n'));
    setPasteError(null);
  };

  const handleRemoveInvalidPasteRows = () => {
    const invalidLineNos = new Set(
      parsedPasteResult.rows.filter((r) => !r.isValid).map((r) => r.rowIndex)
    );
    if (invalidLineNos.size === 0) return;
    const lines = pasteRawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const filteredLines = lines.filter((_, idx) => !invalidLineNos.has(idx + 1));
    setPasteRawText(filteredLines.join('\n'));
    setPasteError(null);
  };

  const handleSubmitBulkPaste = () => {
    setPasteError(null);
    if (parsedPasteResult.rows.length === 0) {
      setPasteError('Tempelkan minimal 1 baris data pengeluaran dari Excel terlebih dahulu.');
      return;
    }
    if (parsedPasteResult.invalidCount > 0) {
      setPasteError(
        `Masih ada ${parsedPasteResult.invalidCount} baris yang belum valid. Perbaiki di kotak teks atau klik "Hapus Baris Bermasalah".`
      );
      return;
    }
    if (parsedPasteResult.validPayloads.length === 0) {
      setPasteError('Tidak ada data valid yang siap disimpan.');
      return;
    }

    if (onAddRecordsBatch) {
      onAddRecordsBatch(parsedPasteResult.validPayloads);
    } else {
      parsedPasteResult.validPayloads.forEach((payload) => onAddRecord(payload));
    }

    setIsFormModalOpen(false);
    setEditingRecord(null);
    setFormError(null);
    setPasteRawText('');
    setPasteError(null);
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-gradient-to-b from-white via-white to-slate-50/90 border border-slate-300/90 border-b-[4px] border-b-slate-300 rounded-xl p-5 shadow-[0_10px_22px_-6px_rgba(15,23,42,0.14),0_4px_8px_-2px_rgba(15,23,42,0.07),inset_0_1px_0_rgba(255,255,255,0.95)]">
        <div>
          <h2 className="text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <Flame className="w-5 h-5 text-amber-600 shrink-0" />
            <span className="text-slate-900">Operasional Pengeluaran Batubara</span>
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Pencatatan pengeluaran batubara harian maupun per periode serta penyesuaian saldo akhir stok aktual
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openAddModal()}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold rounded-lg border-b-2 border-amber-700/70 transition-colors shadow-xs cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Input Pengeluaran Batubara</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-gradient-to-b from-white to-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold rounded-lg border border-slate-300 border-b-2 border-b-slate-300 transition-colors shadow-xs cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-emerald-700" />
            <span>Ekspor CSV / Excel</span>
          </button>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-gradient-to-b from-white via-white to-slate-50/90 border border-slate-300/90 border-b-[4px] border-b-slate-300 rounded-xl p-4 shadow-[0_10px_22px_-6px_rgba(15,23,42,0.16),0_4px_8px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.95)] hover:-translate-y-0.5 hover:shadow-[0_14px_26px_-6px_rgba(15,23,42,0.2),0_6px_10px_-3px_rgba(15,23,42,0.1),inset_0_1px_0_rgba(255,255,255,1)] transition-all duration-200">
          <div className="flex items-center justify-between text-slate-600 text-xs font-semibold mb-1">
            <span>Pengeluaran Hari Ini</span>
            <Flame className="w-4 h-4 text-amber-600" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 font-mono-num">
              {kpiStats.todayTons.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <span className="text-xs font-semibold text-slate-500">Ton</span>
          </div>
          <div className="mt-1.5 text-[11px] text-slate-600 font-mono-num">
            {kpiStats.todayKg.toLocaleString('id-ID')} Kg · <strong className="text-amber-800">{kpiStats.todayCount}</strong> pencatatan hari ini
          </div>
        </div>

        <div className="bg-gradient-to-b from-white via-white to-slate-50/90 border border-slate-300/90 border-b-[4px] border-b-slate-300 rounded-xl p-4 shadow-[0_10px_22px_-6px_rgba(15,23,42,0.16),0_4px_8px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.95)] hover:-translate-y-0.5 hover:shadow-[0_14px_26px_-6px_rgba(15,23,42,0.2),0_6px_10px_-3px_rgba(15,23,42,0.1),inset_0_1px_0_rgba(255,255,255,1)] transition-all duration-200">
          <div className="flex items-center justify-between text-slate-600 text-xs font-semibold mb-1">
            <span>Total Pengeluaran Kumulatif</span>
            <TrendingDown className="w-4 h-4 text-rose-600" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold text-rose-800 font-mono-num">
              {kpiStats.totalOutgoingTons.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <span className="text-xs font-semibold text-slate-500">Ton</span>
          </div>
          <div className="mt-1.5 text-[11px] text-slate-600 font-mono-num">
            {kpiStats.totalOutgoingKg.toLocaleString('id-ID')} Kg · <strong className="text-slate-900">{kpiStats.totalCount}</strong> total catatan
          </div>
        </div>

        <div className="bg-gradient-to-b from-white via-white to-slate-50/90 border border-slate-300/90 border-b-[4px] border-b-slate-300 rounded-xl p-4 shadow-[0_10px_22px_-6px_rgba(15,23,42,0.16),0_4px_8px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.95)] hover:-translate-y-0.5 hover:shadow-[0_14px_26px_-6px_rgba(15,23,42,0.2),0_6px_10px_-3px_rgba(15,23,42,0.1),inset_0_1px_0_rgba(255,255,255,1)] transition-all duration-200">
          <div className="flex items-center justify-between text-slate-600 text-xs font-semibold mb-1">
            <span>Total Penerimaan Netto (Masuk)</span>
            <Scale className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold text-emerald-800 font-mono-num">
              {kpiStats.totalIncomingTons.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <span className="text-xs font-semibold text-slate-500">Ton</span>
          </div>
          <div className="mt-1.5 text-[11px] text-slate-600 font-mono-num">
            {kpiStats.totalIncomingKg.toLocaleString('id-ID')} Kg terealisasi di terminal
          </div>
        </div>

        <div className="bg-gradient-to-b from-white via-white to-slate-50/90 border border-slate-300/90 border-b-[4px] border-b-slate-300 rounded-xl p-4 shadow-[0_10px_22px_-6px_rgba(15,23,42,0.16),0_4px_8px_-2px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.95)] hover:-translate-y-0.5 hover:shadow-[0_14px_26px_-6px_rgba(15,23,42,0.2),0_6px_10px_-3px_rgba(15,23,42,0.1),inset_0_1px_0_rgba(255,255,255,1)] transition-all duration-200">
          <div className="flex items-center justify-between text-slate-600 text-xs font-semibold mb-1">
            <span>Estimasi Saldo Stok Batubara</span>
            <PackageCheck className="w-4 h-4 text-sky-600" />
          </div>
          <div className="flex items-baseline gap-2">
            <span
              className={`text-2xl font-bold font-mono-num ${
                kpiStats.estimatedStockBalanceKg < 0 ? 'text-rose-700' : 'text-sky-900'
              }`}
            >
              {kpiStats.estimatedStockBalanceTons.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <span className="text-xs font-semibold text-slate-500">Ton</span>
          </div>
          <div className="mt-1.5 text-[11px] text-slate-600 font-mono-num">
            {kpiStats.estimatedStockBalanceKg.toLocaleString('id-ID')} Kg (Masuk − Keluar)
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          {/* Scope Semua / Hari Ini / Per Periode */}
          <div className="flex flex-wrap items-center gap-1 bg-white p-1 rounded-lg border border-slate-300 shadow-2xs">
            <button
              type="button"
              onClick={() => setDateScope('ALL')}
              className={`px-2.5 py-1 rounded text-xs font-semibold transition-colors cursor-pointer ${
                dateScope === 'ALL'
                  ? 'bg-amber-500 text-slate-950 font-bold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Semua ({records.length})
            </button>
            <button
              type="button"
              onClick={() => setDateScope('TODAY')}
              className={`px-2.5 py-1 rounded text-xs font-semibold transition-colors cursor-pointer ${
                dateScope === 'TODAY'
                  ? 'bg-amber-500 text-slate-950 font-bold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Hari Ini ({kpiStats.todayCount})
            </button>
            <button
              type="button"
              onClick={() => {
                setDateScope('PERIOD');
                if (!filterPeriodStart) {
                  setFilterPeriodStart(defaultPeriodStartDate);
                }
                if (!filterPeriodEnd) {
                  setFilterPeriodEnd(todayStr);
                }
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold transition-colors cursor-pointer ${
                dateScope === 'PERIOD'
                  ? 'bg-amber-500 text-slate-950 font-bold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <CalendarRange className="w-3.5 h-3.5" />
              <span>Per Periode</span>
            </button>
          </div>

          {dateScope === 'PERIOD' && (
            <div className="flex flex-wrap items-center gap-1.5 bg-amber-50/70 px-2.5 py-1 rounded-lg border border-amber-300 text-xs">
              <span className="font-bold text-amber-900">Dari:</span>
              <input
                type="date"
                aria-label="Filter Periode Dari Tanggal"
                value={filterPeriodStart}
                onChange={(e) => setFilterPeriodStart(e.target.value)}
                className="px-2 py-0.5 rounded border border-amber-300 bg-white text-slate-800 font-mono-num text-xs focus:outline-none focus:border-amber-500"
              />
              <span className="font-bold text-amber-900">s/d:</span>
              <input
                type="date"
                aria-label="Filter Periode Sampai Tanggal"
                value={filterPeriodEnd}
                min={filterPeriodStart || undefined}
                onChange={(e) => setFilterPeriodEnd(e.target.value)}
                className="px-2 py-0.5 rounded border border-amber-300 bg-white text-slate-800 font-mono-num text-xs focus:outline-none focus:border-amber-500"
              />
            </div>
          )}

          {/* Shift Filter */}
          <div className="flex flex-wrap items-center gap-1 bg-white p-1 rounded-lg border border-slate-300 shadow-2xs">
            {(['ALL', 'SHIFT 1', 'SHIFT 2', 'SHIFT 3', 'ALL SHIFT'] as const).map((sh) => (
              <button
                key={sh}
                type="button"
                onClick={() => setShiftFilter(sh)}
                className={`px-2.5 py-1 rounded text-xs font-semibold transition-colors cursor-pointer ${
                  shiftFilter === sh
                    ? 'bg-amber-500 text-slate-950 font-bold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {sh === 'ALL' ? 'Semua Shift' : sh === 'ALL SHIFT' ? 'All Shift (1–3)' : sh}
              </button>
            ))}
          </div>
        </div>

        {/* Right Dropdown Filters */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex items-center">
            <Building2 className="w-3.5 h-3.5 text-amber-600 absolute left-2.5 pointer-events-none" />
            <select
              aria-label="Filter Unit Tujuan"
              value={unitFilter}
              onChange={(e) => setUnitFilter(e.target.value)}
              className="appearance-none bg-white border border-slate-300 hover:border-amber-500 focus:border-amber-500 focus:outline-none rounded-lg pl-8 pr-8 py-1.5 text-xs font-semibold text-slate-800 shadow-2xs cursor-pointer min-w-[175px]"
            >
              <option value="">Semua Unit Tujuan</option>
              {registeredUnitOptions.map((u) => (
                <option key={u.name} value={u.name}>
                  {u.name} ({u.count} Data)
                </option>
              ))}
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-slate-500 absolute right-2.5 pointer-events-none" />
          </div>

          <span className="px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-300 text-xs font-mono-num font-bold text-amber-900">
            Total Tampil: {(filteredTotalKg / 1000).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Ton
          </span>
        </div>
      </div>

      {/* Main Data Table: Riwayat Pengeluaran (Output) */}
      <div className="bg-white border border-slate-300 rounded-xl overflow-hidden shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3.5 bg-slate-50 border-b border-slate-300">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-100 border border-amber-300 flex items-center justify-center text-amber-700 shrink-0">
              <History className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 uppercase tracking-wide">
                Riwayat Pengeluaran (Output)
              </h3>
              <p className="text-[11px] text-slate-600">
                Daftar pencatatan pengeluaran batubara harian per shift dan unit pemakaian
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs font-mono-num">
            <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-slate-700 font-semibold">
              <strong className="text-slate-900">{filteredRecords.length}</strong> Catatan
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-100 text-slate-700 border-b border-slate-300 font-bold uppercase text-[11px]">
              <tr>
                <th className="py-3 px-3 whitespace-nowrap">Tgl & Jam</th>
                <th className="py-3 px-3 whitespace-nowrap">Shift</th>
                <th className="py-3 px-3 whitespace-nowrap">Unit Tujuan</th>
                <th className="py-3 px-3 whitespace-nowrap">Asal Stockpile</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Qty (Kg)</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Qty (Ton)</th>
                <th className="py-3 px-3 whitespace-nowrap">Alat / Armada</th>
                <th className="py-3 px-3 whitespace-nowrap">Nama Operator</th>
                <th className="py-3 px-3 whitespace-nowrap">Keterangan</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Aksi</th>
              </tr>

              {/* Baris Pencarian Per Kolom */}
              <tr className="bg-slate-50 border-t border-slate-200">
                <th className="px-2 py-2 font-normal normal-case">
                  <div className="relative flex items-center">
                    <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                    <input
                      type="text"
                      value={colDate}
                      onChange={(e) => setColDate(e.target.value)}
                      placeholder="Cari Tgl/Jam..."
                      className="w-full min-w-[96px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500"
                    />
                    {colDate && (
                      <button
                        type="button"
                        onClick={() => setColDate('')}
                        className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                      >
                        ×
                      </button>
                    )}
                  </div>
                </th>

                <th className="px-2 py-2 font-normal normal-case">
                  <select
                    aria-label="Filter Shift Kolom"
                    value={shiftFilter}
                    onChange={(e) =>
                      setShiftFilter(
                        e.target.value as 'ALL' | 'SHIFT 1' | 'SHIFT 2' | 'SHIFT 3' | 'ALL SHIFT'
                      )
                    }
                    className="w-full min-w-[96px] px-2 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 focus:outline-none focus:ring-1 focus:ring-amber-500 cursor-pointer"
                  >
                    <option value="ALL">Semua</option>
                    <option value="SHIFT 1">SHIFT 1</option>
                    <option value="SHIFT 2">SHIFT 2</option>
                    <option value="SHIFT 3">SHIFT 3</option>
                    <option value="ALL SHIFT">ALL SHIFT (1–3)</option>
                  </select>
                </th>

                <th className="px-2 py-2 font-normal normal-case">
                  <div className="relative flex items-center">
                    <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                    <input
                      type="text"
                      value={colUnit}
                      onChange={(e) => setColUnit(e.target.value)}
                      placeholder="Cari Unit..."
                      className="w-full min-w-[100px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500"
                    />
                    {colUnit && (
                      <button
                        type="button"
                        onClick={() => setColUnit('')}
                        className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                      >
                        ×
                      </button>
                    )}
                  </div>
                </th>

                <th className="px-2 py-2 font-normal normal-case">
                  <div className="relative flex items-center">
                    <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                    <input
                      type="text"
                      value={colStockpile}
                      onChange={(e) => setColStockpile(e.target.value)}
                      placeholder="Cari Stockpile..."
                      className="w-full min-w-[105px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500"
                    />
                    {colStockpile && (
                      <button
                        type="button"
                        onClick={() => setColStockpile('')}
                        className="absolute right-1 text-slate-400 hover:text-slate-700 text-xs px-0.5 cursor-pointer"
                      >
                        ×
                      </button>
                    )}
                  </div>
                </th>

                <th className="px-2 py-2 font-normal normal-case">
                  <div className="relative flex items-center">
                    <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                    <input
                      type="text"
                      value={colQtyKg}
                      onChange={(e) => setColQtyKg(e.target.value)}
                      placeholder="Kg..."
                      className="w-full min-w-[78px] pl-6 pr-4 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500"
                    />
                  </div>
                </th>

                <th className="px-2 py-2 font-normal normal-case">
                  <div className="relative flex items-center">
                    <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                    <input
                      type="text"
                      value={colQtyTon}
                      onChange={(e) => setColQtyTon(e.target.value)}
                      placeholder="Ton..."
                      className="w-full min-w-[76px] pl-6 pr-4 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500"
                    />
                  </div>
                </th>

                <th className="px-2 py-2 font-normal normal-case">
                  <div className="relative flex items-center">
                    <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                    <input
                      type="text"
                      value={colEquipment}
                      onChange={(e) => setColEquipment(e.target.value)}
                      placeholder="Cari Alat..."
                      className="w-full min-w-[96px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500"
                    />
                  </div>
                </th>

                <th className="px-2 py-2 font-normal normal-case">
                  <div className="relative flex items-center">
                    <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                    <input
                      type="text"
                      value={colOperator}
                      onChange={(e) => setColOperator(e.target.value)}
                      placeholder="Cari Operator..."
                      className="w-full min-w-[105px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500"
                    />
                  </div>
                </th>

                <th className="px-2 py-2 font-normal normal-case">
                  <div className="relative flex items-center">
                    <Search className="w-3 h-3 text-slate-400 absolute left-2 pointer-events-none" />
                    <input
                      type="text"
                      value={colNotes}
                      onChange={(e) => setColNotes(e.target.value)}
                      placeholder="Cari Ket..."
                      className="w-full min-w-[105px] pl-6 pr-5 py-1 text-[11px] rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500"
                    />
                  </div>
                </th>

                <th className="px-2 py-2 text-right font-normal normal-case">
                  <button
                    type="button"
                    disabled={!isAnyFilterActive}
                    onClick={handleResetAllFilters}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-semibold transition-colors ${
                      isAnyFilterActive
                        ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-300 cursor-pointer'
                        : 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                    }`}
                    title="Reset seluruh filter"
                  >
                    <X className="w-3 h-3" />
                    <span>Reset</span>
                  </button>
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-200">
              {filteredRecords.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-12 px-4 text-center">
                    <Flame className="w-9 h-9 text-slate-300 mx-auto mb-2" />
                    {records.length === 0 ? (
                      <div className="space-y-2">
                        <p className="text-sm font-bold text-slate-700">
                          Belum ada data Operasional Pengeluaran Batubara.
                        </p>
                        <p className="text-xs text-slate-500 max-w-md mx-auto">
                          Klik tombol <strong>Input Pengeluaran Batubara</strong> di atas untuk mencatat pemakaian batubara harian per shift dan unit tujuan.
                        </p>
                        <button
                          type="button"
                          onClick={() => openAddModal()}
                          className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs rounded-lg transition-colors cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                          <span>Input Pengeluaran Pertama</span>
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <p className="text-sm font-bold text-slate-700">
                          Tidak ada data pengeluaran yang cocok dengan filter pencarian.
                        </p>
                        <button
                          type="button"
                          onClick={handleResetAllFilters}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs rounded-lg transition-colors cursor-pointer"
                        >
                          Reset Semua Filter
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ) : (
                paginatedRecords.map((rec) => {
                  const shiftBadge =
                    rec.shift === 'ALL SHIFT'
                      ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                      : rec.shift === 'SHIFT 1'
                        ? 'bg-amber-50 text-amber-900 border-amber-300'
                        : rec.shift === 'SHIFT 2'
                          ? 'bg-sky-50 text-sky-900 border-sky-300'
                          : 'bg-indigo-50 text-indigo-900 border-indigo-300';
                  const isPeriodRec = Boolean(
                    rec.periodStartDate &&
                      rec.periodEndDate &&
                      rec.periodStartDate !== rec.periodEndDate
                  );
                  const recPeriodDays = isPeriodRec
                    ? countDaysInclusive(rec.periodStartDate, rec.periodEndDate)
                    : 1;

                  return (
                    <tr key={rec.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-3 whitespace-nowrap font-mono-num">
                        {isPeriodRec ? (
                          <div>
                            <div className="font-bold text-slate-900">
                              {formatDisplayDate(rec.periodStartDate)} – {formatDisplayDate(rec.periodEndDate)}
                            </div>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-[10px] font-bold text-sky-800">
                                Periode {recPeriodDays} Hari
                              </span>
                              <span className="text-[10.5px] text-amber-800 font-semibold">
                                {rec.time ? `${rec.time} WIB` : ''}
                              </span>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="font-bold text-slate-900">{formatDisplayDate(rec.date)}</div>
                            <div className="text-[11px] text-amber-800 font-semibold">
                              {rec.time ? `${rec.time} WIB` : '-'}
                            </div>
                          </>
                        )}
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className={`inline-block px-2 py-0.5 rounded border text-[10px] font-bold font-mono-num ${shiftBadge}`}>
                          {rec.shift === 'ALL SHIFT' ? 'ALL SHIFT (1–3)' : rec.shift}
                        </span>
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className="font-bold text-slate-900">{rec.destinationUnit}</span>
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 border border-slate-300 text-[11px] font-semibold text-slate-800">
                          <Warehouse className="w-3 h-3 text-sky-600" />
                          {rec.sourceStockpile}
                        </span>
                      </td>

                      <td className="py-3 px-3 text-right whitespace-nowrap font-mono-num font-bold text-slate-900">
                        {rec.quantityKg.toLocaleString('id-ID')} kg
                      </td>

                      <td className="py-3 px-3 text-right whitespace-nowrap font-mono-num font-bold text-amber-900">
                        {Number(rec.quantityTons || 0).toFixed(2)} Ton
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap text-slate-700 font-medium">
                        {rec.equipmentUsed || '-'}
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-semibold text-slate-900">{rec.operatorName}</div>
                        {rec.supervisorName && (
                          <div className="text-[10px] text-slate-500">Shift Leader: {rec.supervisorName}</div>
                        )}
                      </td>

                      <td className="py-3 px-3 min-w-[150px] max-w-[260px]">
                        {rec.isStockReconciliation && (
                          <div className="mb-1">
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-800 font-mono-num">
                              <SlidersHorizontal className="w-2.5 h-2.5" />
                              <span>
                                Samakan Saldo
                                {typeof rec.targetStockBalanceKg === 'number'
                                  ? ` → ${rec.targetStockBalanceKg.toLocaleString('id-ID')} Kg`
                                  : ''}
                              </span>
                            </span>
                          </div>
                        )}
                        <div className="text-[11px] text-slate-700 whitespace-normal break-words leading-snug">
                          {rec.notes || <span className="text-slate-400">-</span>}
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(rec)}
                            className="p-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 transition-colors cursor-pointer"
                            title="Edit data pengeluaran"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingRecord(rec)}
                            className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 transition-colors cursor-pointer"
                            title="Hapus data pengeluaran"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        {filteredRecords.length > 0 && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-3 bg-slate-50 border-t border-slate-200 text-xs">
            <div className="text-slate-600 font-mono-num">
              Menampilkan <strong className="text-slate-900">{startIndex + 1}</strong>–<strong className="text-slate-900">{endIndex}</strong> dari <strong className="text-slate-900">{filteredRecords.length}</strong> data pengeluaran
            </div>

            {totalPages > 1 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safeCurrentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                    safeCurrentPage <= 1
                      ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                      : 'bg-white hover:bg-slate-100 text-slate-800 border-slate-300 cursor-pointer'
                  }`}
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Sebelumnya</span>
                </button>

                <span className="px-2.5 py-1 rounded bg-white border border-slate-300 font-mono-num font-bold text-slate-800">
                  {safeCurrentPage} / {totalPages}
                </span>

                <button
                  type="button"
                  disabled={safeCurrentPage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                    safeCurrentPage >= totalPages
                      ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                      : 'bg-white hover:bg-slate-100 text-slate-800 border-slate-300 cursor-pointer'
                  }`}
                >
                  <span>Berikutnya</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Rekap Pengeluaran Batubara (Mingguan / Bulanan / Tahunan) — Boiler FBC 1 & Boiler FBC 2 */}
      <div className="bg-white border border-slate-300 rounded-xl overflow-hidden shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 px-4 sm:px-5 py-4 bg-slate-50 border-b border-slate-300">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-100 border border-amber-300 flex items-center justify-center text-amber-700 shrink-0 mt-0.5">
              <BarChart3 className="w-4.5 h-4.5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 uppercase tracking-wide">
                Rekap Pengeluaran Batubara ({recapPeriod === 'MINGGUAN' ? 'Mingguan' : recapPeriod === 'BULANAN' ? 'Bulanan' : 'Tahunan'}) — Boiler FBC 1 &amp; Boiler FBC 2
              </h3>
              <p className="text-[11px] text-slate-600 mt-0.5">
                Akumulasi pemakaian batubara otomatis dari data Riwayat Pengeluaran (Output) untuk evaluasi beban Boiler FBC 1 dan Boiler FBC 2
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex items-center bg-white border border-slate-300 rounded-lg p-1 gap-0.5 shadow-2xs text-xs">
              {(['MINGGUAN', 'BULANAN', 'TAHUNAN'] as const).map((period) => (
                <button
                  key={period}
                  type="button"
                  onClick={() => setRecapPeriod(period)}
                  className={`px-3 py-1 rounded-md font-bold transition-colors cursor-pointer ${
                    recapPeriod === period
                      ? 'bg-amber-500 text-slate-950 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  {period === 'MINGGUAN' ? 'Mingguan' : period === 'BULANAN' ? 'Bulanan' : 'Tahunan'}
                </button>
              ))}
            </div>

            {periodicBoilerRecap.rows.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const headers = [
                    'Periode',
                    'Rentang Tanggal',
                    'Boiler FBC 1 (Kg)',
                    'Boiler FBC 1 (Ton)',
                    'Boiler FBC 2 (Kg)',
                    'Boiler FBC 2 (Ton)',
                    ...(periodicBoilerRecap.hasOtherUnits ? ['Unit Lainnya (Kg)', 'Unit Lainnya (Ton)'] : []),
                    'Total Pengeluaran (Kg)',
                    'Total Pengeluaran (Ton)',
                    'Jumlah Input',
                  ];
                  const csvRows = periodicBoilerRecap.rows.map((r) => [
                    r.label,
                    r.subLabel,
                    r.fbc1Kg,
                    (r.fbc1Kg / 1000).toFixed(2),
                    r.fbc2Kg,
                    (r.fbc2Kg / 1000).toFixed(2),
                    ...(periodicBoilerRecap.hasOtherUnits ? [r.otherKg, (r.otherKg / 1000).toFixed(2)] : []),
                    r.totalKg,
                    (r.totalKg / 1000).toFixed(2),
                    r.totalCount,
                  ]);
                  downloadCsvFile(
                    `rekap_pengeluaran_${recapPeriod.toLowerCase()}_boiler_fbc_${todayStr}.csv`,
                    headers,
                    csvRows
                  );
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold rounded-lg border border-slate-300 transition-colors shadow-2xs cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-emerald-700" />
                <span>Ekspor Rekap</span>
              </button>
            )}
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          {/* 3 Kartu Ringkasan Boiler FBC 1, Boiler FBC 2, dan Gabungan */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="rounded-xl border border-amber-200 bg-gradient-to-br from-white via-amber-50/50 to-amber-100/50 p-3.5 shadow-2xs">
              <div className="flex items-center justify-between text-amber-900 font-bold uppercase text-[10.5px] tracking-wide">
                <span>Total Boiler FBC 1</span>
                <span className="px-2 py-0.5 rounded bg-amber-100 border border-amber-300 font-mono-num text-[10px]">
                  {periodicBoilerRecap.fbc1SharePct.toFixed(1)}%
                </span>
              </div>
              <div className="mt-1.5 flex items-baseline gap-2 font-mono-num">
                <span className="text-xl font-black text-amber-950">
                  {(periodicBoilerRecap.totalFbc1Kg / 1000).toLocaleString('id-ID', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </span>
                <span className="text-xs font-bold text-amber-800">Ton</span>
              </div>
              <div className="mt-1 text-[11px] text-slate-600 font-mono-num">
                {periodicBoilerRecap.totalFbc1Kg.toLocaleString('id-ID')} Kg ·{' '}
                <strong className="text-slate-900">{periodicBoilerRecap.totalFbc1Count}</strong> catatan
              </div>
            </div>

            <div className="rounded-xl border border-sky-200 bg-gradient-to-br from-white via-sky-50/55 to-blue-100/45 p-3.5 shadow-2xs">
              <div className="flex items-center justify-between text-sky-900 font-bold uppercase text-[10.5px] tracking-wide">
                <span>Total Boiler FBC 2</span>
                <span className="px-2 py-0.5 rounded bg-sky-100 border border-sky-300 font-mono-num text-[10px]">
                  {periodicBoilerRecap.fbc2SharePct.toFixed(1)}%
                </span>
              </div>
              <div className="mt-1.5 flex items-baseline gap-2 font-mono-num">
                <span className="text-xl font-black text-sky-950">
                  {(periodicBoilerRecap.totalFbc2Kg / 1000).toLocaleString('id-ID', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </span>
                <span className="text-xs font-bold text-sky-800">Ton</span>
              </div>
              <div className="mt-1 text-[11px] text-slate-600 font-mono-num">
                {periodicBoilerRecap.totalFbc2Kg.toLocaleString('id-ID')} Kg ·{' '}
                <strong className="text-slate-900">{periodicBoilerRecap.totalFbc2Count}</strong> catatan
              </div>
            </div>

            <div className="rounded-xl border border-slate-300 bg-gradient-to-br from-white via-slate-50 to-slate-100/80 p-3.5 shadow-2xs">
              <div className="flex items-center justify-between text-slate-700 font-bold uppercase text-[10.5px] tracking-wide">
                <span>Total Pengeluaran ({periodicBoilerRecap.rows.length} Periode)</span>
                <Flame className="w-4 h-4 text-amber-600 shrink-0" />
              </div>
              <div className="mt-1.5 flex items-baseline gap-2 font-mono-num">
                <span className="text-xl font-black text-slate-900">
                  {(periodicBoilerRecap.grandTotalKg / 1000).toLocaleString('id-ID', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </span>
                <span className="text-xs font-bold text-slate-600">Ton</span>
              </div>
              <div className="mt-1 text-[11px] text-slate-600 font-mono-num">
                Rerata:{' '}
                <strong className="text-slate-900">
                  {(periodicBoilerRecap.avgTotalPerPeriodKg / 1000).toLocaleString('id-ID', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}{' '}
                  Ton
                </strong>{' '}
                / {recapPeriod === 'MINGGUAN' ? 'minggu' : recapPeriod === 'BULANAN' ? 'bulan' : 'tahun'}
              </div>
            </div>
          </div>

          {/* Tabel Rekap Mingguan / Bulanan / Tahunan */}
          {periodicBoilerRecap.rows.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 py-8 px-4 text-center text-xs text-slate-600">
              Belum ada data pengeluaran batubara untuk direkap. Setelah data dicatat pada{' '}
              <strong className="text-slate-900">Riwayat Pengeluaran (Output)</strong>, rekap mingguan, bulanan, dan tahunan untuk{' '}
              <strong className="text-slate-900">Boiler FBC 1</strong> &amp;{' '}
              <strong className="text-slate-900">Boiler FBC 2</strong> akan tampil otomatis di sini.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-300">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[10.5px] border-b border-slate-300">
                  <tr>
                    <th className="py-3 px-3.5 whitespace-nowrap">Periode / Rentang</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">Boiler FBC 1</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">Boiler FBC 2</th>
                    {periodicBoilerRecap.hasOtherUnits && (
                      <th className="py-3 px-3 text-right whitespace-nowrap">Unit Lainnya</th>
                    )}
                    <th className="py-3 px-3 text-right whitespace-nowrap">Total Output</th>
                    <th className="py-3 px-3.5 whitespace-nowrap min-w-[180px]">Komposisi FBC 1 vs FBC 2</th>
                    <th className="py-3 px-3 text-center whitespace-nowrap">Input</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {paginatedRecapRows.map((row) => {
                    const fbc1Pct = row.totalKg > 0 ? (row.fbc1Kg / row.totalKg) * 100 : 0;
                    const fbc2Pct = row.totalKg > 0 ? (row.fbc2Kg / row.totalKg) * 100 : 0;

                    return (
                      <tr
                        key={row.key}
                        className={`transition-colors ${row.isCurrent ? 'bg-amber-50/45' : 'hover:bg-slate-50'}`}
                      >
                        <td className="py-3 px-3.5 whitespace-nowrap">
                          <div className="font-bold text-slate-900 flex items-center gap-1.5">
                            <span>{row.label}</span>
                            {row.isCurrent && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                                Berjalan
                              </span>
                            )}
                          </div>
                          <div className="text-[10.5px] text-slate-500 font-mono-num">{row.subLabel}</div>
                        </td>

                        <td className="py-3 px-3 text-right font-mono-num whitespace-nowrap">
                          <div className="font-black text-amber-900">
                            {(row.fbc1Kg / 1000).toLocaleString('id-ID', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}{' '}
                            Ton
                          </div>
                          <div className="text-[10.5px] text-slate-500">
                            {row.fbc1Kg.toLocaleString('id-ID')} Kg
                          </div>
                        </td>

                        <td className="py-3 px-3 text-right font-mono-num whitespace-nowrap">
                          <div className="font-black text-sky-900">
                            {(row.fbc2Kg / 1000).toLocaleString('id-ID', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}{' '}
                            Ton
                          </div>
                          <div className="text-[10.5px] text-slate-500">
                            {row.fbc2Kg.toLocaleString('id-ID')} Kg
                          </div>
                        </td>

                        {periodicBoilerRecap.hasOtherUnits && (
                          <td className="py-3 px-3 text-right font-mono-num whitespace-nowrap">
                            <div className="font-bold text-slate-800">
                              {(row.otherKg / 1000).toLocaleString('id-ID', {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}{' '}
                              Ton
                            </div>
                            <div className="text-[10.5px] text-slate-500">
                              {row.otherKg.toLocaleString('id-ID')} Kg
                            </div>
                          </td>
                        )}

                        <td className="py-3 px-3 text-right font-mono-num whitespace-nowrap">
                          <div className="font-black text-slate-900">
                            {(row.totalKg / 1000).toLocaleString('id-ID', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}{' '}
                            Ton
                          </div>
                          <div className="text-[10.5px] text-slate-500">
                            {row.totalKg.toLocaleString('id-ID')} Kg
                          </div>
                        </td>

                        <td className="py-3 px-3.5">
                          <div className="w-full h-2.5 rounded-full bg-slate-200 overflow-hidden flex">
                            <div
                              className="h-full bg-amber-500 transition-all"
                              style={{ width: `${fbc1Pct}%` }}
                              title={`Boiler FBC 1: ${fbc1Pct.toFixed(1)}%`}
                            />
                            <div
                              className="h-full bg-sky-500 transition-all"
                              style={{ width: `${fbc2Pct}%` }}
                              title={`Boiler FBC 2: ${fbc2Pct.toFixed(1)}%`}
                            />
                          </div>
                          <div className="flex items-center justify-between text-[10px] font-mono-num font-bold mt-1">
                            <span className="text-amber-800">FBC 1: {fbc1Pct.toFixed(1)}%</span>
                            <span className="text-sky-800">FBC 2: {fbc2Pct.toFixed(1)}%</span>
                          </div>
                        </td>

                        <td className="py-3 px-3 text-center font-mono-num font-bold text-slate-700 whitespace-nowrap">
                          {row.totalCount}x
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="bg-slate-100 border-t-2 border-slate-300 font-bold text-slate-900 text-[11px]">
                  <tr>
                    <td className="py-3 px-3.5 uppercase tracking-wider">
                      TOTAL REKAP ({recapPeriod})
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num whitespace-nowrap">
                      <div className="font-black text-amber-900">
                        {(periodicBoilerRecap.totalFbc1Kg / 1000).toLocaleString('id-ID', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{' '}
                        Ton
                      </div>
                      <div className="text-[10px] text-slate-600 font-normal">
                        {periodicBoilerRecap.totalFbc1Kg.toLocaleString('id-ID')} Kg
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num whitespace-nowrap">
                      <div className="font-black text-sky-900">
                        {(periodicBoilerRecap.totalFbc2Kg / 1000).toLocaleString('id-ID', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{' '}
                        Ton
                      </div>
                      <div className="text-[10px] text-slate-600 font-normal">
                        {periodicBoilerRecap.totalFbc2Kg.toLocaleString('id-ID')} Kg
                      </div>
                    </td>
                    {periodicBoilerRecap.hasOtherUnits && (
                      <td className="py-3 px-3 text-right font-mono-num whitespace-nowrap">
                        {(periodicBoilerRecap.totalOtherKg / 1000).toLocaleString('id-ID', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{' '}
                        Ton
                      </td>
                    )}
                    <td className="py-3 px-3 text-right font-mono-num whitespace-nowrap">
                      <div className="font-black text-slate-950">
                        {(periodicBoilerRecap.grandTotalKg / 1000).toLocaleString('id-ID', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{' '}
                        Ton
                      </div>
                      <div className="text-[10px] text-slate-600 font-normal">
                        {periodicBoilerRecap.grandTotalKg.toLocaleString('id-ID')} Kg
                      </div>
                    </td>
                    <td className="py-3 px-3.5 font-mono-num text-[10.5px]">
                      <span className="text-amber-900">FBC 1: {periodicBoilerRecap.fbc1SharePct.toFixed(1)}%</span>
                      <span className="text-slate-400 mx-1.5">·</span>
                      <span className="text-sky-900">FBC 2: {periodicBoilerRecap.fbc2SharePct.toFixed(1)}%</span>
                    </td>
                    <td className="py-3 px-3 text-center font-mono-num font-bold">
                      {periodicBoilerRecap.grandTotalCount}x
                    </td>
                  </tr>
                </tfoot>
              </table>

              {/* Pagination Bar Rekap Periode (5 data per halaman) */}
              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-3 bg-slate-50 border-t border-slate-300 text-xs">
                <div className="text-slate-600 font-mono-num">
                  Menampilkan <strong className="text-slate-900">{recapStartIndex + 1}</strong>–<strong className="text-slate-900">{recapEndIndex}</strong> dari <strong className="text-slate-900">{periodicBoilerRecap.rows.length}</strong> periode
                </div>

                {recapTotalPages > 1 && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={safeRecapCurrentPage <= 1}
                      onClick={() => setRecapCurrentPage((p) => Math.max(1, p - 1))}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                        safeRecapCurrentPage <= 1
                          ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                          : 'bg-white hover:bg-slate-100 text-slate-800 border-slate-300 cursor-pointer'
                      }`}
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span>Sebelumnya</span>
                    </button>

                    <span className="px-2.5 py-1 rounded bg-white border border-slate-300 font-mono-num font-bold text-slate-800">
                      {safeRecapCurrentPage} / {recapTotalPages}
                    </span>

                    <button
                      type="button"
                      disabled={safeRecapCurrentPage >= recapTotalPages}
                      onClick={() => setRecapCurrentPage((p) => Math.min(recapTotalPages, p + 1))}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                        safeRecapCurrentPage >= recapTotalPages
                          ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                          : 'bg-white hover:bg-slate-100 text-slate-800 border-slate-300 cursor-pointer'
                      }`}
                    >
                      <span>Berikutnya</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Grafik Perbandingan Boiler FBC 1 vs Boiler FBC 2 */}
          <div className="rounded-xl border border-slate-300 bg-white p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <h4 className="text-xs sm:text-sm font-extrabold text-slate-900 tracking-wide flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    Grafik Perbandingan Pemakaian Batubara — Boiler FBC 1 vs Boiler FBC 2 (
                    {recapPeriod === 'MINGGUAN'
                      ? 'Per Minggu'
                      : recapPeriod === 'BULANAN'
                        ? 'Per Bulan'
                        : 'Per Tahun'}
                    )
                  </span>
                </h4>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Perbandingan tonase pengeluaran (Ton) secara berdampingan antar unit boiler sesuai periode rekap aktif
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs font-semibold">
                <div className="flex items-center gap-1.5">
                  <span className="w-3.5 h-3.5 rounded-xs bg-gradient-to-t from-amber-600 to-amber-400 border border-amber-600/30 inline-block" />
                  <span className="text-slate-800">Boiler FBC 1</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-3.5 h-3.5 rounded-xs bg-gradient-to-t from-sky-600 to-sky-400 border border-sky-600/30 inline-block" />
                  <span className="text-slate-800">Boiler FBC 2</span>
                </div>
              </div>
            </div>

            {periodicBoilerRecap.chartRows.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/70 px-4 py-6">
                <div className="max-w-md mx-auto space-y-4">
                  {/* Baseline preview 0 Ton */}
                  <div className="flex items-end justify-center gap-10 h-28 border-b border-slate-300 pb-2 px-6">
                    <div className="flex flex-col items-center gap-1.5">
                      <span className="text-[11px] font-mono-num font-bold text-amber-800">0,00 Ton</span>
                      <div className="w-12 h-2 rounded-t bg-amber-300/80 border border-amber-400" />
                      <span className="text-[11px] font-bold text-slate-700">Boiler FBC 1</span>
                    </div>
                    <div className="flex flex-col items-center gap-1.5">
                      <span className="text-[11px] font-mono-num font-bold text-sky-800">0,00 Ton</span>
                      <div className="w-12 h-2 rounded-t bg-sky-300/80 border border-sky-400" />
                      <span className="text-[11px] font-bold text-slate-700">Boiler FBC 2</span>
                    </div>
                  </div>
                  <p className="text-center text-xs text-slate-600">
                    Grafik perbandingan <strong className="text-slate-900">Boiler FBC 1</strong> dan{' '}
                    <strong className="text-slate-900">Boiler FBC 2</strong> akan otomatis tergambar per{' '}
                    {recapPeriod === 'MINGGUAN' ? 'minggu' : recapPeriod === 'BULANAN' ? 'bulan' : 'tahun'} begitu data pengeluaran dicatat.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Area Grafik Batang Berdampingan dengan Sumbu Y */}
                <div className="overflow-x-auto pb-1">
                  <div className="min-w-[460px] pt-16 px-2">
                    <div className="flex items-stretch gap-3">
                      {/* Label Sumbu Y */}
                      <div className="w-14 shrink-0 h-56 flex flex-col justify-between items-end pr-2 text-[10.5px] font-mono-num text-slate-500 select-none pb-0.5">
                        {[1, 0.75, 0.5, 0.25, 0].map((ratio) => {
                          const tickVal = periodicBoilerRecap.chartMaxTons * ratio;
                          return (
                            <span key={ratio} className="leading-none">
                              {tickVal >= 1000
                                ? `${(tickVal / 1000).toFixed(1)}k`
                                : Number.isInteger(tickVal)
                                  ? tickVal.toLocaleString('id-ID')
                                  : tickVal.toLocaleString('id-ID', {
                                      minimumFractionDigits: 1,
                                      maximumFractionDigits: 1,
                                    })}
                            </span>
                          );
                        })}
                      </div>

                      {/* Grid & Grouped Bars */}
                      <div className="flex-1 relative">
                        {/* Garis bantu horizontal */}
                        <div className="absolute inset-x-0 top-0 h-56 flex flex-col justify-between pointer-events-none">
                          {[0, 1, 2, 3, 4].map((idx) => (
                            <div
                              key={idx}
                              className={`w-full ${
                                idx === 4 ? 'border-b border-slate-400' : 'border-b border-dashed border-slate-200'
                              }`}
                            />
                          ))}
                        </div>

                        {/* Kolom Periode */}
                        <div className="relative z-10 flex items-end justify-around gap-3 sm:gap-5 px-2 sm:px-4">
                          {periodicBoilerRecap.chartRows.map((row, idx) => {
                            const fbc1Tons = row.fbc1Kg / 1000;
                            const fbc2Tons = row.fbc2Kg / 1000;
                            const fbc1HeightPct =
                              fbc1Tons > 0
                                ? Math.max(4, Math.min(100, (fbc1Tons / periodicBoilerRecap.chartMaxTons) * 100))
                                : 0;
                            const fbc2HeightPct =
                              fbc2Tons > 0
                                ? Math.max(4, Math.min(100, (fbc2Tons / periodicBoilerRecap.chartMaxTons) * 100))
                                : 0;
                            const boilerSumKg = row.fbc1Kg + row.fbc2Kg;
                            const fbc1RelPct = boilerSumKg > 0 ? (row.fbc1Kg / boilerSumKg) * 100 : 0;
                            const fbc2RelPct = boilerSumKg > 0 ? (row.fbc2Kg / boilerSumKg) * 100 : 0;
                            const diffTons = fbc1Tons - fbc2Tons;
                            const tooltipAlign =
                              periodicBoilerRecap.chartRows.length > 1 && idx === 0
                                ? 'left-0'
                                : periodicBoilerRecap.chartRows.length > 1 &&
                                    idx === periodicBoilerRecap.chartRows.length - 1
                                  ? 'right-0'
                                  : 'left-1/2 -translate-x-1/2';

                            const formatShortTon = (t: number) => {
                              if (t <= 0) return '0';
                              if (t >= 1000) return `${(t / 1000).toFixed(1)}k`;
                              return t.toLocaleString('id-ID', {
                                minimumFractionDigits: t < 10 ? 2 : 1,
                                maximumFractionDigits: t < 10 ? 2 : 1,
                              });
                            };

                            return (
                              <div
                                key={row.key}
                                className="flex-1 max-w-[140px] flex flex-col items-center group relative"
                              >
                                {/* Hover Tooltip Detail */}
                                <div
                                  className={`absolute bottom-full mb-2 ${tooltipAlign} z-30 hidden group-hover:flex flex-col pointer-events-none whitespace-nowrap bg-white border border-slate-300 text-slate-900 text-[11px] px-3 py-2 rounded-lg shadow-lg ring-1 ring-slate-900/5 space-y-1`}
                                >
                                  <div className="font-bold text-slate-900 border-b border-slate-200 pb-1">
                                    {row.label}
                                    <span className="block text-[10px] font-normal text-slate-500 font-mono-num">
                                      {row.subLabel}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between gap-4 font-mono-num">
                                    <span className="text-amber-800 font-semibold">Boiler FBC 1:</span>
                                    <span className="font-bold text-amber-950">
                                      {fbc1Tons.toLocaleString('id-ID', {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 2,
                                      })}{' '}
                                      Ton ({fbc1RelPct.toFixed(1)}%)
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between gap-4 font-mono-num">
                                    <span className="text-sky-800 font-semibold">Boiler FBC 2:</span>
                                    <span className="font-bold text-sky-950">
                                      {fbc2Tons.toLocaleString('id-ID', {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 2,
                                      })}{' '}
                                      Ton ({fbc2RelPct.toFixed(1)}%)
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between gap-4 font-mono-num border-t border-slate-100 pt-1 text-[10.5px]">
                                    <span className="text-slate-600">Selisih (FBC 1 − FBC 2):</span>
                                    <span className="font-bold text-slate-900">
                                      {diffTons > 0 ? '+' : ''}
                                      {diffTons.toLocaleString('id-ID', {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 2,
                                      })}{' '}
                                      Ton
                                    </span>
                                  </div>
                                </div>

                                {/* Sepasang Batang FBC 1 & FBC 2 */}
                                <div className="w-full h-56 flex items-end justify-center gap-1.5 sm:gap-2">
                                  {/* Bar Boiler FBC 1 */}
                                  <div className="flex-1 max-w-[38px] h-full flex items-end justify-center">
                                    <div
                                      className={`relative w-full rounded-t-md transition-all duration-300 ${
                                        fbc1Tons > 0
                                          ? 'bg-gradient-to-t from-amber-600 via-amber-500 to-amber-400 group-hover:brightness-105 shadow-xs'
                                          : 'bg-slate-200/80 h-[2px]'
                                      }`}
                                      style={fbc1Tons > 0 ? { height: `${fbc1HeightPct}%` } : undefined}
                                      title={`Boiler FBC 1 (${row.label}): ${fbc1Tons.toFixed(2)} Ton`}
                                    >
                                      <span className="absolute -top-4 left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] font-mono-num font-bold text-amber-900 leading-none">
                                        {formatShortTon(fbc1Tons)}
                                      </span>
                                    </div>
                                  </div>

                                  {/* Bar Boiler FBC 2 */}
                                  <div className="flex-1 max-w-[38px] h-full flex items-end justify-center">
                                    <div
                                      className={`relative w-full rounded-t-md transition-all duration-300 ${
                                        fbc2Tons > 0
                                          ? 'bg-gradient-to-t from-sky-600 via-sky-500 to-sky-400 group-hover:brightness-105 shadow-xs'
                                          : 'bg-slate-200/80 h-[2px]'
                                      }`}
                                      style={fbc2Tons > 0 ? { height: `${fbc2HeightPct}%` } : undefined}
                                      title={`Boiler FBC 2 (${row.label}): ${fbc2Tons.toFixed(2)} Ton`}
                                    >
                                      <span className="absolute -top-4 left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] font-mono-num font-bold text-sky-900 leading-none">
                                        {formatShortTon(fbc2Tons)}
                                      </span>
                                    </div>
                                  </div>
                                </div>

                                {/* Label Periode Sumbu X */}
                                <div className="mt-2 text-center">
                                  <div
                                    className={`text-[11px] font-bold leading-tight truncate max-w-[115px] ${
                                      row.isCurrent ? 'text-amber-800' : 'text-slate-800'
                                    }`}
                                  >
                                    {row.shortLabel}
                                  </div>
                                  <div className="text-[10px] font-mono-num text-slate-500 leading-tight mt-0.5">
                                    {((row.fbc1Kg + row.fbc2Kg) / 1000).toLocaleString('id-ID', {
                                      minimumFractionDigits: 1,
                                      maximumFractionDigits: 1,
                                    })}{' '}
                                    T
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    <div className="mt-1 pl-16 text-[10.5px] text-slate-500 font-mono-num">
                      Satuan sumbu Y: Ton Batubara · Arahkan kursor ke batang periode untuk rincian &amp; selisih
                    </div>
                  </div>
                </div>

                {/* Bar Perbandingan Kumulatif Head-to-Head FBC 1 vs FBC 2 */}
                <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3.5 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-800">
                      Proporsi Kumulatif Boiler FBC 1 vs Boiler FBC 2
                    </span>
                    <span className="font-mono-num text-[11px] text-slate-700">
                      Selisih:{' '}
                      <strong className="text-slate-950">
                        {(Math.abs(periodicBoilerRecap.fbcDiffKg) / 1000).toLocaleString('id-ID', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{' '}
                        Ton
                      </strong>{' '}
                      {periodicBoilerRecap.fbcDiffKg > 0
                        ? '(Boiler FBC 1 lebih tinggi)'
                        : periodicBoilerRecap.fbcDiffKg < 0
                          ? '(Boiler FBC 2 lebih tinggi)'
                          : '(Seimbang)'}
                    </span>
                  </div>

                  {(() => {
                    const combined = periodicBoilerRecap.fbcCombinedKg;
                    const fbc1HeadPct = combined > 0 ? (periodicBoilerRecap.totalFbc1Kg / combined) * 100 : 50;
                    const fbc2HeadPct = combined > 0 ? (periodicBoilerRecap.totalFbc2Kg / combined) * 100 : 50;
                    return (
                      <>
                        <div className="w-full h-3 rounded-full bg-slate-200 overflow-hidden flex">
                          <div
                            className="h-full bg-gradient-to-r from-amber-600 to-amber-400 transition-all duration-300"
                            style={{ width: `${fbc1HeadPct}%` }}
                          />
                          <div
                            className="h-full bg-gradient-to-r from-sky-500 to-sky-600 transition-all duration-300"
                            style={{ width: `${fbc2HeadPct}%` }}
                          />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-num">
                          <span className="font-bold text-amber-900">
                            Boiler FBC 1:{' '}
                            {(periodicBoilerRecap.totalFbc1Kg / 1000).toLocaleString('id-ID', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}{' '}
                            Ton ({fbc1HeadPct.toFixed(1)}%)
                          </span>
                          <span className="font-bold text-sky-900">
                            Boiler FBC 2:{' '}
                            {(periodicBoilerRecap.totalFbc2Kg / 1000).toLocaleString('id-ID', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}{' '}
                            Ton ({fbc2HeadPct.toFixed(1)}%)
                          </span>
                        </div>
                      </>
                    );
                  })()}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Modal Tambah / Edit Pengeluaran Batubara (Full Space Layout) */}
      {isFormModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-2 sm:p-4"
          onClick={() => setIsFormModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="outgoing-form-title"
            className="w-full max-w-[96vw] h-[calc(100vh-1rem)] sm:h-[calc(100vh-2rem)] rounded-2xl bg-white border border-slate-300 shadow-2xl overflow-hidden text-slate-900 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header Sticky */}
            <div className="flex items-center justify-between px-5 sm:px-7 py-4 border-b border-slate-200 bg-slate-50 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-100 border border-amber-300 flex items-center justify-center text-amber-700 shrink-0">
                  <Flame className="w-5 h-5" />
                </div>
                <div>
                  <h3 id="outgoing-form-title" className="text-base font-extrabold text-slate-900 tracking-tight">
                    {editingRecord ? 'Edit Pengeluaran Batubara' : 'Input Pengeluaran Batubara Harian'}
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Catat jumlah pemakaian / pengeluaran batubara operasional dari stockpile (per shift maupun total All Shift 1–3)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsFormModalOpen(false)}
                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200/80 transition-colors cursor-pointer"
                title="Tutup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body Form Full-Space */}
            <form onSubmit={handleSubmitForm} className="flex-1 flex flex-col min-h-0">
              <div className="flex-1 overflow-y-auto px-5 sm:px-7 py-5 sm:py-6 space-y-5 text-xs sm:text-sm">
                {formError && (
                  <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-300 text-rose-800 font-semibold flex items-center gap-2 text-xs">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                {/* Mode Input Pengeluaran: Harian vs Per Periode vs Tempel Data Excel */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/75 p-4 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <CalendarRange className="w-4 h-4 text-amber-600 shrink-0" />
                      <span className="text-xs font-extrabold text-slate-800 uppercase tracking-wide">
                        Mode Input Pengeluaran
                      </span>
                    </div>

                    <div className="inline-flex flex-wrap items-center gap-1 bg-white p-1 rounded-lg border border-slate-300 shadow-2xs">
                      <button
                        type="button"
                        onClick={() =>
                          setFormState((prev) => ({ ...prev, dateMode: 'DAILY' }))
                        }
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          formState.dateMode === 'DAILY'
                            ? 'bg-amber-500 text-slate-950 shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <Calendar className="w-3.5 h-3.5" />
                        <span>Pengeluaran Harian</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setFormState((prev) => ({
                            ...prev,
                            dateMode: 'PERIOD',
                            periodStartDate: prev.periodStartDate || defaultPeriodStartDate,
                            periodEndDate: prev.periodEndDate || prev.date || todayStr,
                          }))
                        }
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          formState.dateMode === 'PERIOD'
                            ? 'bg-amber-500 text-slate-950 shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <CalendarRange className="w-3.5 h-3.5" />
                        <span>Per Periode (Dari – Sampai)</span>
                      </button>

                      {!editingRecord && (
                        <button
                          type="button"
                          onClick={() => {
                            setFormError(null);
                            setPasteError(null);
                            setFormState((prev) => ({
                              ...prev,
                              dateMode: 'EXCEL_PASTE',
                            }));
                          }}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                            formState.dateMode === 'EXCEL_PASTE'
                              ? 'bg-emerald-600 text-white shadow-2xs'
                              : 'text-emerald-800 hover:bg-emerald-50'
                          }`}
                        >
                          <ClipboardPaste className="w-3.5 h-3.5" />
                          <span>Tempel Data Excel</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {formState.dateMode === 'EXCEL_PASTE' ? (
                    <div className="space-y-4 pt-1 text-xs">
                      {pasteError && (
                        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-300 text-rose-800 font-semibold flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <AlertTriangle className="w-4 h-4 shrink-0" />
                            <span>{pasteError}</span>
                          </div>
                          {parsedPasteResult.invalidCount > 0 && (
                            <button
                              type="button"
                              onClick={handleRemoveInvalidPasteRows}
                              className="px-2.5 py-1 rounded-md bg-white border border-rose-300 text-rose-700 hover:bg-rose-100 text-[11px] font-bold cursor-pointer whitespace-nowrap"
                            >
                              Hapus {parsedPasteResult.invalidCount} Baris Bermasalah
                            </button>
                          )}
                        </div>
                      )}

                      <div className="rounded-xl border border-emerald-200 bg-white p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-2">
                            <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />
                            <span className="font-extrabold text-slate-900 text-xs">
                              Input Massal via Copy-Paste Draft Excel / Google Sheets
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={handleCopyPasteHeaderToClipboard}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                            >
                              {copiedPasteHeader ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                                  <span className="text-emerald-700 font-bold">Header Tersalin!</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5 text-slate-600" />
                                  <span>Salin Header ke Excel</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={handleDownloadPasteTemplateCsv}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <Download className="w-3.5 h-3.5 text-emerald-700" />
                              <span>Unduh Template Excel (.CSV)</span>
                            </button>

                            <button
                              type="button"
                              onClick={handleInsertSamplePasteData}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-200 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <ClipboardPaste className="w-3.5 h-3.5 text-sky-700" />
                              <span>Isi Contoh Draft</span>
                            </button>
                          </div>
                        </div>

                        <div className="inline-flex items-center gap-1 bg-slate-100 p-1 rounded-lg border border-slate-300">
                          <button
                            type="button"
                            onClick={() => setPasteFormatMode('STANDARD_11')}
                            className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                              pasteFormatMode === 'STANDARD_11'
                                ? 'bg-amber-500 text-slate-950 shadow-2xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Format Lengkap Tabel / Ekspor (11 Kolom)
                          </button>
                          <button
                            type="button"
                            onClick={() => setPasteFormatMode('COMPACT_8')}
                            className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                              pasteFormatMode === 'COMPACT_8'
                                ? 'bg-amber-500 text-slate-950 shadow-2xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Format Ringkas Harian (8 Kolom)
                          </button>
                        </div>

                        <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2.5">
                          <div className="text-[11px] font-bold text-slate-700 mb-1.5">
                            Urutan Kolom di Excel (baris header paling atas otomatis dilewati jika ikut tersalin):
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 font-mono-num text-[11px] text-slate-700">
                            {(pasteFormatMode === 'COMPACT_8' ? COMPACT_8_HEADERS : STANDARD_11_HEADERS).map(
                              (colName, idx, arr) => (
                                <React.Fragment key={colName}>
                                  <span className="font-semibold text-slate-900">
                                    {idx + 1}. {colName}
                                  </span>
                                  {idx < arr.length - 1 && (
                                    <span className="text-slate-400" aria-hidden="true">
                                      →
                                    </span>
                                  )}
                                </React.Fragment>
                              )
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 mt-1.5">
                            Tips: Tanggal bisa format <span className="font-mono-num font-semibold text-slate-700">04/12/2026</span> atau <span className="font-mono-num font-semibold text-slate-700">2026-12-04</span> · Shift bisa tulis <span className="font-mono-num font-semibold text-slate-700">1 / SHIFT 1 / ALL SHIFT</span> · Unit Tujuan bisa tulis <span className="font-mono-num font-semibold text-slate-700">FBC 1 / Boiler FBC 1</span> · Jika kolom Qty (Kg) kosong tetapi Qty (Ton) diisi, sistem otomatis konversi Ton ke Kg.
                          </p>
                        </div>

                        {/* Nilai Default Fallback */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              Jam Default (jika kosong)
                            </label>
                            <input
                              type="time"
                              value={pasteDefaults.defaultTime}
                              onChange={(e) =>
                                setPasteDefaults((prev) => ({ ...prev, defaultTime: e.target.value }))
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-mono-num"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              Shift Default (jika kosong)
                            </label>
                            <select
                              value={pasteDefaults.defaultShift}
                              onChange={(e) =>
                                setPasteDefaults((prev) => ({
                                  ...prev,
                                  defaultShift: e.target.value as OutgoingPasteDefaults['defaultShift'],
                                }))
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold cursor-pointer"
                            >
                              <option value="SHIFT 1">SHIFT 1</option>
                              <option value="SHIFT 2">SHIFT 2</option>
                              <option value="SHIFT 3">SHIFT 3</option>
                              <option value="ALL SHIFT">ALL SHIFT (1–3)</option>
                            </select>
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              Stockpile Default (jika kosong)
                            </label>
                            <input
                              type="text"
                              list="outgoing-stockpile-options"
                              placeholder="Coal Storage"
                              value={pasteDefaults.defaultStockpile}
                              onChange={(e) =>
                                setPasteDefaults((prev) => ({ ...prev, defaultStockpile: e.target.value }))
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              Alat Default (jika kosong)
                            </label>
                            <input
                              type="text"
                              list="outgoing-equipment-options"
                              placeholder="Wheel Loader"
                              value={pasteDefaults.defaultEquipment}
                              onChange={(e) =>
                                setPasteDefaults((prev) => ({ ...prev, defaultEquipment: e.target.value }))
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              Operator Default (jika kosong)
                            </label>
                            <input
                              type="text"
                              placeholder="Opsional: nama operator"
                              value={pasteDefaults.defaultOperator}
                              onChange={(e) =>
                                setPasteDefaults((prev) => ({ ...prev, defaultOperator: e.target.value }))
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Kotak Paste */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <label htmlFor="outgoing-excel-paste-textarea" className="text-xs font-bold text-slate-800">
                            Tempel Data dari Excel / Google Sheets (Ctrl+V di sini):
                          </label>
                          {pasteRawText.trim().length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setPasteRawText('');
                                setPasteError(null);
                              }}
                              className="text-[11px] font-semibold text-rose-700 hover:text-rose-900 underline cursor-pointer"
                            >
                              Bersihkan Teks
                            </button>
                          )}
                        </div>

                        <textarea
                          id="outgoing-excel-paste-textarea"
                          rows={6}
                          value={pasteRawText}
                          onChange={(e) => {
                            setPasteRawText(e.target.value);
                            if (pasteError) setPasteError(null);
                          }}
                          placeholder={
                            pasteFormatMode === 'COMPACT_8'
                              ? 'Blok baris data di Excel lalu Ctrl+C -> Ctrl+V di kotak ini...\nContoh:\n04/12/2026\tSHIFT 1\tBoiler FBC 1\tCoal Storage\t18500\tWheel Loader\tBudi\tFeeding pagi'
                              : 'Blok baris data di Excel lalu Ctrl+C -> Ctrl+V di kotak ini...\nContoh:\n04/12/2026\t08:00\tSHIFT 1\tBoiler FBC 1\tCoal Storage\t18500\t18.50\tWheel Loader\tBudi\tHendra\tFeeding pagi'
                          }
                          className="w-full px-3.5 py-3 rounded-xl border border-slate-300 bg-white font-mono-num text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500"
                        />
                      </div>

                      {/* Tabel Pratinjau */}
                      {parsedPasteResult.rows.length > 0 && (
                        <div className="space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-bold text-slate-900">
                                Pratinjau Data Terbaca ({parsedPasteResult.rows.length} baris)
                              </span>
                              {parsedPasteResult.skippedHeader && (
                                <span className="text-[11px] text-sky-800 font-medium">
                                  · Baris header Excel otomatis dilewati
                                </span>
                              )}
                              <span className="text-[11px] text-emerald-800 font-bold font-mono-num">
                                · {parsedPasteResult.validPayloads.length} siap simpan
                              </span>
                              {parsedPasteResult.invalidCount > 0 && (
                                <span className="text-[11px] text-rose-700 font-bold font-mono-num">
                                  · {parsedPasteResult.invalidCount} perlu diperbaiki
                                </span>
                              )}
                            </div>

                            {parsedPasteResult.invalidCount > 0 && (
                              <button
                                type="button"
                                onClick={handleRemoveInvalidPasteRows}
                                className="px-2.5 py-1 rounded-md bg-rose-50 hover:bg-rose-100 border border-rose-300 text-rose-800 text-[11px] font-bold cursor-pointer"
                              >
                                Hapus Baris Bermasalah ({parsedPasteResult.invalidCount})
                              </button>
                            )}
                          </div>

                          <div className="overflow-x-auto max-h-72 rounded-xl border border-slate-300 bg-white">
                            <table className="w-full text-left text-[11.5px] border-collapse">
                              <thead className="sticky top-0 z-10 bg-slate-100 text-slate-700 font-bold uppercase text-[10.5px] border-b border-slate-300">
                                <tr>
                                  <th className="py-2.5 px-2.5 whitespace-nowrap">Baris</th>
                                  <th className="py-2.5 px-2.5 whitespace-nowrap">Tanggal / Jam</th>
                                  <th className="py-2.5 px-2.5 whitespace-nowrap">Shift</th>
                                  <th className="py-2.5 px-2.5 whitespace-nowrap">Unit Tujuan</th>
                                  <th className="py-2.5 px-2.5 whitespace-nowrap">Stockpile</th>
                                  <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Qty (Kg)</th>
                                  <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Ton</th>
                                  <th className="py-2.5 px-2.5 whitespace-nowrap">Alat</th>
                                  <th className="py-2.5 px-2.5 whitespace-nowrap">Operator</th>
                                  <th className="py-2.5 px-2.5 whitespace-nowrap">Keterangan</th>
                                  <th className="py-2.5 px-2.5 whitespace-nowrap">Status / Validasi</th>
                                  <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Hapus</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200 bg-white">
                                {parsedPasteResult.rows.map((row) => (
                                  <tr
                                    key={row.rowIndex}
                                    className={row.isValid ? 'hover:bg-slate-50' : 'bg-rose-50/75'}
                                  >
                                    <td className="py-2 px-2.5 font-mono-num text-slate-500 whitespace-nowrap">
                                      #{row.rowIndex}
                                    </td>
                                    <td className="py-2 px-2.5 font-mono-num whitespace-nowrap">
                                      <div className="font-bold text-slate-900">
                                        {row.preview.date ? formatDisplayDate(row.preview.date) : '-'}
                                      </div>
                                      <div className="text-[10.5px] text-slate-500">
                                        {row.preview.time || '-'} WIB
                                      </div>
                                    </td>
                                    <td className="py-2 px-2.5 font-mono-num font-bold text-slate-800 whitespace-nowrap">
                                      {row.preview.shift}
                                    </td>
                                    <td className="py-2 px-2.5 font-bold text-slate-900 whitespace-nowrap">
                                      {row.preview.destinationUnit || '-'}
                                    </td>
                                    <td className="py-2 px-2.5 text-slate-700 whitespace-nowrap">
                                      {row.preview.sourceStockpile || '-'}
                                    </td>
                                    <td className="py-2 px-2.5 text-right font-mono-num font-bold text-slate-900 whitespace-nowrap">
                                      {row.preview.quantityKg > 0
                                        ? `${row.preview.quantityKg.toLocaleString('id-ID')} kg`
                                        : '-'}
                                    </td>
                                    <td className="py-2 px-2.5 text-right font-mono-num font-bold text-amber-900 whitespace-nowrap">
                                      {row.preview.quantityKg > 0
                                        ? `${row.preview.quantityTons.toFixed(2)} T`
                                        : '-'}
                                    </td>
                                    <td className="py-2 px-2.5 text-slate-700 whitespace-nowrap">
                                      {row.preview.equipmentUsed || '-'}
                                    </td>
                                    <td className="py-2 px-2.5 whitespace-nowrap">
                                      <div className="font-semibold text-slate-900">
                                        {row.preview.operatorName || '-'}
                                      </div>
                                      {row.preview.supervisorName && (
                                        <div className="text-[10px] text-slate-500">
                                          SL: {row.preview.supervisorName}
                                        </div>
                                      )}
                                    </td>
                                    <td className="py-2 px-2.5 max-w-[190px] text-slate-700 truncate" title={row.preview.notes || ''}>
                                      {row.preview.notes || '-'}
                                    </td>
                                    <td className="py-2 px-2.5 min-w-[180px]">
                                      {row.isValid ? (
                                        <span className="inline-flex items-center gap-1 text-emerald-700 font-bold">
                                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                          <span>Siap Simpan</span>
                                        </span>
                                      ) : (
                                        <div className="text-rose-700 font-semibold leading-snug">
                                          {row.errors.join(' · ')}
                                        </div>
                                      )}
                                    </td>
                                    <td className="py-2 px-2.5 text-right whitespace-nowrap">
                                      <button
                                        type="button"
                                        onClick={() => handleRemovePasteRowByLineNo(row.rowIndex)}
                                        className="p-1 rounded text-rose-600 hover:bg-rose-100 cursor-pointer"
                                        title="Hapus baris ini"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : formState.dateMode === 'DAILY' ? (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1.5">
                          Tanggal Pengeluaran *
                        </label>
                        <div className="relative">
                          <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                          <input
                            type="date"
                            required
                            value={formState.date}
                            onChange={(e) => setFormState((prev) => ({ ...prev, date: e.target.value }))}
                            className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm font-mono-num"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1.5">
                          Jam Pencatatan
                        </label>
                        <div className="relative">
                          <Clock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                          <input
                            type="time"
                            value={formState.time}
                            onChange={(e) => setFormState((prev) => ({ ...prev, time: e.target.value }))}
                            className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm font-mono-num"
                          />
                        </div>
                      </div>

                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                          <label className="text-xs font-bold text-slate-700">
                            Shift Kerja *
                          </label>
                          <label className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-emerald-300 bg-emerald-50 text-[11px] font-bold text-emerald-900 cursor-pointer select-none hover:bg-emerald-100 transition-colors">
                            <input
                              type="checkbox"
                              checked={formState.shift === 'ALL SHIFT'}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  if (formState.shift !== 'ALL SHIFT') {
                                    setLastSingleShift(formState.shift);
                                  }
                                  setFormState((prev) => ({ ...prev, shift: 'ALL SHIFT' }));
                                } else {
                                  setFormState((prev) => ({ ...prev, shift: lastSingleShift }));
                                }
                              }}
                              className="w-3.5 h-3.5 accent-emerald-600 rounded cursor-pointer"
                            />
                            <span>Mode All Shift (Shift 1–3)</span>
                          </label>
                        </div>

                        <select
                          value={formState.shift}
                          onChange={(e) => {
                            const val = e.target.value as 'SHIFT 1' | 'SHIFT 2' | 'SHIFT 3' | 'ALL SHIFT';
                            if (val !== 'ALL SHIFT') {
                              setLastSingleShift(val);
                            }
                            setFormState((prev) => ({
                              ...prev,
                              shift: val,
                            }));
                          }}
                          className={`w-full px-3 py-2.5 rounded-lg border text-xs sm:text-sm font-semibold cursor-pointer ${
                            formState.shift === 'ALL SHIFT'
                              ? 'border-emerald-400 bg-emerald-50/40 text-emerald-950'
                              : 'border-slate-300 bg-white'
                          }`}
                        >
                          <option value="SHIFT 1">SHIFT 1</option>
                          <option value="SHIFT 2">SHIFT 2</option>
                          <option value="SHIFT 3">SHIFT 3</option>
                          <option value="ALL SHIFT">ALL SHIFT (Total Pengeluaran Shift 1–3)</option>
                        </select>

                        {formState.shift === 'ALL SHIFT' && (
                          <p className="mt-1.5 text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md px-2.5 py-1">
                            Mode All Shift aktif: Qty dicatat sebagai pengeluaran total akumulasi Shift 1 s/d Shift 3.
                          </p>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3.5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1.5">
                            Dari Tanggal *
                          </label>
                          <div className="relative">
                            <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                            <input
                              type="date"
                              required
                              value={formState.periodStartDate}
                              onChange={(e) =>
                                setFormState((prev) => ({
                                  ...prev,
                                  periodStartDate: e.target.value,
                                  periodEndDate:
                                    prev.periodEndDate && prev.periodEndDate < e.target.value
                                      ? e.target.value
                                      : prev.periodEndDate,
                                }))
                              }
                              className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm font-mono-num"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1.5">
                            Sampai Tanggal *
                          </label>
                          <div className="relative">
                            <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                            <input
                              type="date"
                              required
                              min={formState.periodStartDate || undefined}
                              value={formState.periodEndDate}
                              onChange={(e) =>
                                setFormState((prev) => ({ ...prev, periodEndDate: e.target.value }))
                              }
                              className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm font-mono-num"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1.5">
                            Jam Pencatatan
                          </label>
                          <div className="relative">
                            <Clock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                            <input
                              type="time"
                              value={formState.time}
                              onChange={(e) => setFormState((prev) => ({ ...prev, time: e.target.value }))}
                              className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm font-mono-num"
                            />
                          </div>
                        </div>

                        <div>
                          <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
                            <label className="text-xs font-bold text-slate-700">
                              Shift Kerja *
                            </label>
                            <label className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-emerald-300 bg-emerald-50 text-[10.5px] font-bold text-emerald-900 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={formState.shift === 'ALL SHIFT'}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    if (formState.shift !== 'ALL SHIFT') {
                                      setLastSingleShift(formState.shift);
                                    }
                                    setFormState((prev) => ({ ...prev, shift: 'ALL SHIFT' }));
                                  } else {
                                    setFormState((prev) => ({ ...prev, shift: lastSingleShift }));
                                  }
                                }}
                                className="w-3 h-3 accent-emerald-600 rounded cursor-pointer"
                              />
                              <span>All Shift</span>
                            </label>
                          </div>

                          <select
                            value={formState.shift}
                            onChange={(e) => {
                              const val = e.target.value as 'SHIFT 1' | 'SHIFT 2' | 'SHIFT 3' | 'ALL SHIFT';
                              if (val !== 'ALL SHIFT') {
                                setLastSingleShift(val);
                              }
                              setFormState((prev) => ({ ...prev, shift: val }));
                            }}
                            className={`w-full px-3 py-2.5 rounded-lg border text-xs sm:text-sm font-semibold cursor-pointer ${
                              formState.shift === 'ALL SHIFT'
                                ? 'border-emerald-400 bg-emerald-50/40 text-emerald-950'
                                : 'border-slate-300 bg-white'
                            }`}
                          >
                            <option value="SHIFT 1">SHIFT 1</option>
                            <option value="SHIFT 2">SHIFT 2</option>
                            <option value="SHIFT 3">SHIFT 3</option>
                            <option value="ALL SHIFT">ALL SHIFT (Shift 1–3)</option>
                          </select>
                        </div>
                      </div>

                      {/* Ringkasan Rentang Periode & Pilihan Cara Simpan */}
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-white border border-sky-200 px-3.5 py-2.5 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-100 text-sky-900 font-bold font-mono-num">
                            <Layers className="w-3.5 h-3.5" />
                            <span>
                              {periodDayCount > 0 ? `${periodDayCount} Hari` : 'Rentang tidak valid'}
                            </span>
                          </span>
                          <span className="text-slate-700 font-medium">
                            {formatDisplayDate(formState.periodStartDate)} s/d{' '}
                            {formatDisplayDate(formState.periodEndDate)}
                          </span>
                          {earliestIncomingDateStr &&
                            earliestIncomingDateStr !== formState.periodStartDate && (
                              <button
                                type="button"
                                onClick={() =>
                                  setFormState((prev) => ({
                                    ...prev,
                                    periodStartDate: earliestIncomingDateStr,
                                    periodEndDate: todayStr,
                                  }))
                                }
                                className="text-[11px] font-bold text-sky-700 hover:text-sky-900 underline cursor-pointer"
                              >
                                Gunakan sejak penerimaan pertama ({formatDisplayDate(earliestIncomingDateStr)})
                              </button>
                            )}
                        </div>

                        {!editingRecord && periodDayCount > 1 && (
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-bold text-slate-600">Simpan sebagai:</span>
                            <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-300 bg-slate-50 text-[11px] font-semibold text-slate-800 cursor-pointer hover:bg-amber-50">
                              <input
                                type="radio"
                                name="periodSaveMode"
                                checked={formState.periodSaveMode === 'SPLIT_DAILY'}
                                onChange={() =>
                                  setFormState((prev) => ({
                                    ...prev,
                                    periodSaveMode: 'SPLIT_DAILY',
                                  }))
                                }
                                className="accent-amber-600 cursor-pointer"
                              />
                              <span>Bagi Rata Per Hari ({periodDayCount} catatan)</span>
                            </label>
                            <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-300 bg-slate-50 text-[11px] font-semibold text-slate-800 cursor-pointer hover:bg-amber-50">
                              <input
                                type="radio"
                                name="periodSaveMode"
                                checked={formState.periodSaveMode === 'SINGLE_SUMMARY'}
                                onChange={() =>
                                  setFormState((prev) => ({
                                    ...prev,
                                    periodSaveMode: 'SINGLE_SUMMARY',
                                  }))
                                }
                                className="accent-amber-600 cursor-pointer"
                              />
                              <span>1 Baris Rekap Periode</span>
                            </label>
                          </div>
                        )}
                      </div>

                      {!editingRecord &&
                        periodDayCount > 1 &&
                        effectiveQuantityKg > 0 && (
                          <div className="text-[11px] text-sky-900 bg-sky-50 border border-sky-200 rounded-lg px-3 py-2 font-medium">
                            {formState.periodSaveMode === 'SPLIT_DAILY' ? (
                              <>
                                Total <strong className="font-mono-num">{effectiveQuantityKg.toLocaleString('id-ID')} Kg</strong>{' '}
                                akan dibagi presisi ke <strong className="font-mono-num">{periodDayCount} hari</strong>{' '}
                                (rata-rata{' '}
                                <strong className="font-mono-num">
                                  ±{Math.round(effectiveQuantityKg / periodDayCount).toLocaleString('id-ID')} Kg/hari
                                </strong>
                                , grafik tren stok &amp; pemakaian harian langsung terbentuk otomatis).
                              </>
                            ) : (
                              <>
                                Dicatat sebagai <strong>1 baris rekap periode</strong> ({formatDisplayDate(formState.periodStartDate)} –{' '}
                                {formatDisplayDate(formState.periodEndDate)}) sebesar{' '}
                                <strong className="font-mono-num">{effectiveQuantityKg.toLocaleString('id-ID')} Kg</strong>{' '}
                                (rata-rata ±{Math.round(effectiveQuantityKg / periodDayCount).toLocaleString('id-ID')} Kg/hari).
                              </>
                            )}
                          </div>
                        )}
                    </div>
                  )}
                </div>

                {formState.dateMode !== 'EXCEL_PASTE' && (
                  <>
                    {/* Panel Penyesuaian / Samakan Saldo Akhir Stok Aktual */}
                    <div
                      className={`rounded-xl border p-4 transition-colors space-y-3 ${
                        formState.matchStockBalance
                          ? 'bg-sky-50/75 border-sky-300'
                          : 'bg-white border-slate-200'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={formState.matchStockBalance}
                            onChange={(e) => handleToggleMatchStockBalance(e.target.checked)}
                            className="w-4 h-4 accent-sky-600 rounded cursor-pointer"
                          />
                          <span className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
                            <SlidersHorizontal className="w-4 h-4 text-sky-700" />
                            <span>Samakan dengan Kondisi Saldo Akhir Stok Aktual (Stock Opname)</span>
                          </span>
                        </label>

                        <span className="text-[11px] font-mono-num font-semibold text-slate-600">
                          Saldo Sistem Saat Ini:{' '}
                          <strong className="text-slate-900">
                            {baseStockBalanceKg.toLocaleString('id-ID')} Kg
                          </strong>{' '}
                          ({(baseStockBalanceKg / 1000).toLocaleString('id-ID', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}{' '}
                          Ton)
                        </span>
                      </div>

                      {formState.matchStockBalance && (
                        <div className="space-y-3 pt-1">
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                            <div className="rounded-lg bg-white border border-slate-200 p-3">
                              <div className="text-[11px] font-semibold text-slate-500">
                                Saldo Stok Sistem Saat Ini
                              </div>
                              <div className="text-base font-extrabold text-slate-900 font-mono-num mt-0.5">
                                {baseStockBalanceKg.toLocaleString('id-ID')} Kg
                              </div>
                              <div className="text-[11px] text-slate-500 font-mono-num">
                                {(baseStockBalanceKg / 1000).toLocaleString('id-ID', {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                })}{' '}
                                Ton
                              </div>
                            </div>

                            <div className="rounded-lg bg-white border-2 border-sky-400 p-3">
                              <div className="flex items-center justify-between gap-2 mb-1">
                                <label className="text-[11px] font-bold text-sky-900">
                                  Target Saldo Akhir Aktual (Kg) *
                                </label>
                                {formState.targetEndingStockKg !== String(PRESET_TARGET_STOCK_BALANCE_KG) && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleTargetEndingStockChange(String(PRESET_TARGET_STOCK_BALANCE_KG))
                                    }
                                    className="text-[10.5px] font-bold text-sky-700 hover:text-sky-900 underline cursor-pointer"
                                  >
                                    Preset 40.214 Kg
                                  </button>
                                )}
                              </div>
                              <input
                                type="number"
                                min={0}
                                step="1"
                                placeholder="Contoh: 40214"
                                value={formState.targetEndingStockKg}
                                onChange={(e) => handleTargetEndingStockChange(e.target.value)}
                                className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 text-sm font-mono-num font-extrabold text-sky-950 focus:outline-none focus:border-sky-500"
                              />
                            </div>

                            <div className="rounded-lg bg-emerald-50 border border-emerald-300 p-3">
                              <div className="text-[11px] font-bold text-emerald-800">
                                Qty Pengeluaran Otomatis
                              </div>
                              <div className="text-base font-extrabold text-emerald-950 font-mono-num mt-0.5">
                                {reconciliationPreview?.isValid
                                  ? `${reconciliationPreview.requiredOutgoingKg.toLocaleString('id-ID')} Kg`
                                  : '0 Kg'}
                              </div>
                              <div className="text-[11px] text-emerald-800 font-mono-num">
                                {reconciliationPreview?.isValid
                                  ? `${(reconciliationPreview.requiredOutgoingKg / 1000).toLocaleString('id-ID', {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                    })} Ton`
                                  : 'Menunggu target valid'}
                              </div>
                            </div>
                          </div>

                          {reconciliationPreview?.isValid ? (
                            <div className="flex items-center gap-2 rounded-lg bg-emerald-50 border border-emerald-300 px-3 py-2 text-xs font-semibold text-emerald-900">
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                              <span>
                                Setelah disimpan, Estimasi Saldo Stok Batubara sistem akan tepat menjadi{' '}
                                <strong className="font-mono-num">
                                  {projectedEndingStockKg.toLocaleString('id-ID')} Kg (
                                  {(projectedEndingStockKg / 1000).toLocaleString('id-ID', {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 2,
                                  })}{' '}
                                  Ton)
                                </strong>
                                .
                              </span>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2 rounded-lg bg-rose-50 border border-rose-300 px-3 py-2 text-xs font-semibold text-rose-800">
                              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                              <span>{reconciliationPreview?.message}</span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1.5">
                          Unit Tujuan / Pemakaian *
                        </label>
                        <select
                          required
                          value={formState.destinationUnit}
                          onChange={(e) =>
                            setFormState((prev) => ({ ...prev, destinationUnit: e.target.value }))
                          }
                          className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-xs sm:text-sm font-semibold cursor-pointer"
                        >
                          {unitSuggestions.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1.5">
                          Asal Stockpile Batubara *
                        </label>
                        <input
                          type="text"
                          required
                          list="outgoing-stockpile-options"
                          placeholder="Contoh: Coal Storage"
                          value={formState.sourceStockpile}
                          onChange={(e) =>
                            setFormState((prev) => ({ ...prev, sourceStockpile: e.target.value }))
                          }
                          className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-xs sm:text-sm"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="flex items-center justify-between text-xs font-bold text-slate-700 mb-1.5">
                          <span>
                            {formState.matchStockBalance
                              ? 'Qty Pengeluaran Penyesuaian Saldo (Kg) *'
                              : formState.dateMode === 'PERIOD'
                                ? 'Total Qty Pengeluaran Periode (Kg) *'
                                : formState.shift === 'ALL SHIFT'
                                  ? 'Qty Pengeluaran Total Shift 1–3 (Kg) *'
                                  : 'Qty Pengeluaran (Kg) *'}
                          </span>
                          <span className="font-mono-num text-amber-800 font-bold">
                            ≈ {parsedPreviewTons} Ton
                          </span>
                        </label>
                        <input
                          type="number"
                          required
                          min={1}
                          step="any"
                          readOnly={formState.matchStockBalance}
                          placeholder="Contoh: 15000"
                          value={
                            formState.matchStockBalance
                              ? reconciliationPreview?.isValid
                                ? String(reconciliationPreview.requiredOutgoingKg)
                                : ''
                              : formState.quantityKg
                          }
                          onChange={(e) =>
                            setFormState((prev) => ({ ...prev, quantityKg: e.target.value }))
                          }
                          className={`w-full px-3.5 py-2.5 rounded-lg border text-xs sm:text-sm font-mono-num font-bold ${
                            formState.matchStockBalance
                              ? 'border-sky-300 bg-sky-50/70 text-sky-950 cursor-not-allowed'
                              : 'border-slate-300'
                          }`}
                        />
                        {formState.matchStockBalance ? (
                          <p className="mt-1 text-[11px] text-sky-800 font-medium">
                            Terhitung otomatis dari selisih saldo sistem dikurangi target saldo akhir aktual.
                          </p>
                        ) : (
                          effectiveQuantityKg > 0 && (
                            <p className="mt-1 text-[11px] text-slate-600 font-mono-num">
                              Estimasi saldo akhir setelah simpan:{' '}
                              <strong
                                className={
                                  projectedEndingStockKg < 0 ? 'text-rose-700' : 'text-slate-900'
                                }
                              >
                                {projectedEndingStockKg.toLocaleString('id-ID')} Kg
                              </strong>{' '}
                              ({(projectedEndingStockKg / 1000).toLocaleString('id-ID', {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}{' '}
                              Ton)
                            </p>
                          )
                        )}
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1.5">
                          Alat / Armada Pengangkut
                        </label>
                        <input
                          type="text"
                          list="outgoing-equipment-options"
                          placeholder="Contoh: Wheel Loader / Belt Conveyor"
                          value={formState.equipmentUsed}
                          onChange={(e) =>
                            setFormState((prev) => ({ ...prev, equipmentUsed: e.target.value }))
                          }
                          className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-xs sm:text-sm"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1.5">
                          Nama Operator *
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="Masukkan nama operator"
                          value={formState.operatorName}
                          onChange={(e) =>
                            setFormState((prev) => ({ ...prev, operatorName: e.target.value }))
                          }
                          className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-xs sm:text-sm"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1.5">
                          Shift Leader
                        </label>
                        <input
                          type="text"
                          placeholder="Opsional: nama Shift Leader"
                          value={formState.supervisorName}
                          onChange={(e) =>
                            setFormState((prev) => ({ ...prev, supervisorName: e.target.value }))
                          }
                          className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-xs sm:text-sm"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        Keterangan Operasional
                      </label>
                      <textarea
                        rows={4}
                        placeholder="Catatan tambahan (misal: pemakaian rutin feeding boiler shift pagi, total akumulasi shift 1-3, kondisi batubara, dll.)"
                        value={formState.notes}
                        onChange={(e) => setFormState((prev) => ({ ...prev, notes: e.target.value }))}
                        className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-xs sm:text-sm"
                      />
                    </div>
                  </>
                )}

                <datalist id="outgoing-stockpile-options">
                  {stockpileSuggestions.map((sp) => (
                    <option key={sp} value={sp} />
                  ))}
                </datalist>
                <datalist id="outgoing-equipment-options">
                  {DEFAULT_EQUIPMENTS.map((eq) => (
                    <option key={eq} value={eq} />
                  ))}
                </datalist>
              </div>

              {/* Footer Sticky */}
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 sm:px-7 py-4 border-t border-slate-200 bg-slate-50 shrink-0">
                <div className="text-xs text-slate-700 font-mono-num">
                  {formState.dateMode === 'EXCEL_PASTE' &&
                    (parsedPasteResult.validPayloads.length > 0 ? (
                      <>
                        Siap simpan:{' '}
                        <strong className="text-slate-950">
                          {parsedPasteResult.validPayloads.length} data
                        </strong>{' '}
                        · Total{' '}
                        <strong className="text-amber-900">
                          {parsedPasteResult.totalValidKg.toLocaleString('id-ID')} Kg (
                          {parsedPasteResult.totalValidTons.toLocaleString('id-ID', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}{' '}
                          Ton)
                        </strong>{' '}
                        · Estimasi saldo akhir:{' '}
                        <strong
                          className={
                            pasteProjectedBalanceKg < 0 ? 'text-rose-700' : 'text-emerald-800'
                          }
                        >
                          {pasteProjectedBalanceKg.toLocaleString('id-ID')} Kg
                        </strong>
                      </>
                    ) : (
                      <span className="text-slate-500">
                        Tempelkan data dari Excel di atas untuk melihat total &amp; estimasi saldo stok.
                      </span>
                    ))}
                </div>

                <div className="flex items-center gap-2.5 ml-auto">
                  <button
                    type="button"
                    onClick={() => setIsFormModalOpen(false)}
                    className="px-5 py-2.5 rounded-lg text-xs sm:text-sm font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 transition-colors cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={
                      formState.dateMode === 'EXCEL_PASTE' &&
                      (parsedPasteResult.validPayloads.length === 0 ||
                        parsedPasteResult.invalidCount > 0)
                    }
                    className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs sm:text-sm font-bold transition-colors shadow-xs ${
                      formState.dateMode === 'EXCEL_PASTE' &&
                      (parsedPasteResult.validPayloads.length === 0 ||
                        parsedPasteResult.invalidCount > 0)
                        ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                        : 'bg-amber-500 hover:bg-amber-600 text-slate-950 cursor-pointer'
                    }`}
                  >
                    <Save className="w-4 h-4" />
                    <span>
                      {editingRecord
                        ? 'Simpan Perubahan'
                        : formState.dateMode === 'EXCEL_PASTE'
                          ? parsedPasteResult.validPayloads.length > 0
                            ? `Simpan ${parsedPasteResult.validPayloads.length} Data Pengeluaran`
                            : 'Simpan Data Pengeluaran'
                          : formState.dateMode === 'PERIOD' &&
                              formState.periodSaveMode === 'SPLIT_DAILY' &&
                              periodDayCount > 1
                            ? `Simpan ${periodDayCount} Catatan Harian`
                            : formState.matchStockBalance
                              ? 'Simpan & Samakan Saldo'
                              : 'Simpan Pengeluaran'}
                    </span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Hapus */}
      {deletingRecord && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
          onClick={() => setDeletingRecord(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md rounded-2xl bg-white border border-slate-300 shadow-2xl overflow-hidden text-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-rose-50/80">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-rose-100 border border-rose-200 flex items-center justify-center text-rose-700 shrink-0">
                  <Trash2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Hapus Data Pengeluaran?</h3>
                  <p className="text-xs text-slate-600">Tindakan ini tidak dapat dibatalkan</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDeletingRecord(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-2 text-xs">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Tanggal / Shift:</span>
                  <strong className="font-mono-num text-slate-900">
                    {formatDisplayDate(deletingRecord.date)} · {deletingRecord.shift}
                  </strong>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Unit Tujuan:</span>
                  <strong className="text-slate-900">{deletingRecord.destinationUnit}</strong>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Qty Pengeluaran:</span>
                  <strong className="font-mono-num text-rose-700">
                    {deletingRecord.quantityKg.toLocaleString('id-ID')} Kg ({Number(deletingRecord.quantityTons || 0).toFixed(2)} Ton)
                  </strong>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-200 bg-slate-50">
              <button
                type="button"
                onClick={() => setDeletingRecord(null)}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = deletingRecord.id;
                  setDeletingRecord(null);
                  onDeleteRecord(id);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white transition-colors shadow-xs cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Ya, Hapus Data</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
