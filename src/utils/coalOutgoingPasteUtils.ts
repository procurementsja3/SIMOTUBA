import { CoalOutgoingRecord } from '../types/coal';

export type OutgoingPasteFormatMode = 'STANDARD_11' | 'COMPACT_8';

export interface OutgoingPasteDefaults {
  defaultTime: string;
  defaultShift: 'SHIFT 1' | 'SHIFT 2' | 'SHIFT 3' | 'ALL SHIFT';
  defaultStockpile: string;
  defaultEquipment: string;
  defaultOperator: string;
}

export interface ParsedOutgoingPasteRow {
  rowIndex: number; // 1-based line number from pasted text
  rawLine: string;
  isValid: boolean;
  errors: string[];
  payload?: Omit<CoalOutgoingRecord, 'id' | 'createdAt' | 'updatedAt'>;
  preview: {
    date: string;
    time: string;
    shift: 'SHIFT 1' | 'SHIFT 2' | 'SHIFT 3' | 'ALL SHIFT';
    destinationUnit: string;
    sourceStockpile: string;
    quantityKg: number;
    quantityTons: number;
    equipmentUsed: string;
    operatorName: string;
    supervisorName: string;
    notes: string;
  };
}

export interface ParsedOutgoingPasteResult {
  skippedHeader: boolean;
  rows: ParsedOutgoingPasteRow[];
  validPayloads: Omit<CoalOutgoingRecord, 'id' | 'createdAt' | 'updatedAt'>[];
  totalValidKg: number;
  totalValidTons: number;
  invalidCount: number;
}

export const STANDARD_11_HEADERS = [
  'Tanggal',
  'Jam',
  'Shift',
  'Unit Tujuan',
  'Asal Stockpile',
  'Qty (Kg)',
  'Qty (Ton)',
  'Alat / Armada',
  'Nama Operator',
  'Shift Leader',
  'Keterangan',
];

export const COMPACT_8_HEADERS = [
  'Tanggal',
  'Shift',
  'Unit Tujuan',
  'Asal Stockpile',
  'Qty (Kg)',
  'Alat / Armada',
  'Nama Operator',
  'Keterangan',
];

export const buildExcelSampleTsv = (mode: OutgoingPasteFormatMode, todayYmd: string): string => {
  const [y, m, d] = todayYmd.split('-');
  const displayDate = y && m && d ? `${d}/${m}/${y}` : '04/12/2026';

  if (mode === 'COMPACT_8') {
    return [
      COMPACT_8_HEADERS.join('\t'),
      `${displayDate}\tSHIFT 1\tBoiler FBC 1\tCoal Storage\t18500\tWheel Loader\tBudi Santoso\tFeeding boiler shift pagi`,
      `${displayDate}\tSHIFT 2\tBoiler FBC 2\tCoal Storage\t16200\tBelt Conveyor\tAndi Wijaya\tFeeding boiler shift siang`,
    ].join('\n');
  }

  return [
    STANDARD_11_HEADERS.join('\t'),
    `${displayDate}\t08:00\tSHIFT 1\tBoiler FBC 1\tCoal Storage\t18500\t18,50\tWheel Loader\tBudi Santoso\tHendra\tFeeding boiler shift pagi`,
    `${displayDate}\t16:00\tSHIFT 2\tBoiler FBC 2\tCoal Storage\t16200\t16,20\tBelt Conveyor\tAndi Wijaya\tHendra\tFeeding boiler shift siang`,
  ].join('\n');
};

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1,
  januari: 1,
  january: 1,
  feb: 2,
  februari: 2,
  february: 2,
  mar: 3,
  maret: 3,
  march: 3,
  apr: 4,
  april: 4,
  mei: 5,
  may: 5,
  jun: 6,
  juni: 6,
  june: 6,
  jul: 7,
  juli: 7,
  july: 7,
  agu: 8,
  agt: 8,
  agustus: 8,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  okt: 10,
  oktober: 10,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  des: 12,
  desember: 12,
  dec: 12,
  december: 12,
};

const isValidCalendarDate = (year: number, month: number, day: number): boolean => {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(year, month - 1, day);
  return dt.getFullYear() === year && dt.getMonth() === month - 1 && dt.getDate() === day;
};

const toYmd = (year: number, month: number, day: number): string => {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
};

export const parseFlexibleDateToYmd = (raw?: string): string | null => {
  const cleaned = (raw || '').trim();
  if (!cleaned) return null;

  // 1. YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:\s.*)?$/.exec(cleaned);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (isValidCalendarDate(y, m, d)) return toYmd(y, m, d);
  }

  // 2. DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY (or MM/DD/YYYY if second > 12)
  const dmyMatch = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})(?:\s.*)?$/.exec(cleaned);
  if (dmyMatch) {
    const first = Number(dmyMatch[1]);
    const second = Number(dmyMatch[2]);
    let year = Number(dmyMatch[3]);
    if (year < 100) year += 2000;

    let day = first;
    let month = second;
    if (first <= 12 && second > 12) {
      // Fallback for US MM/DD/YYYY paste
      month = first;
      day = second;
    }
    if (isValidCalendarDate(year, month, day)) return toYmd(year, month, day);
  }

  // 3. Text month format: "04 Des 2026", "4-Dec-2026", "04 Desember 2026"
  const textMonthMatch = /^(\d{1,2})[\s\-/]+([A-Za-z]+)[\s\-/,]+(\d{2,4})$/.exec(cleaned);
  if (textMonthMatch) {
    const day = Number(textMonthMatch[1]);
    const monthKey = textMonthMatch[2].toLowerCase();
    const month = MONTH_NAME_MAP[monthKey];
    let year = Number(textMonthMatch[3]);
    if (year < 100) year += 2000;
    if (month && isValidCalendarDate(year, month, day)) {
      return toYmd(year, month, day);
    }
  }

  return null;
};

export const parseFlexibleTime = (raw?: string): string | null => {
  const cleaned = (raw || '').trim().replace(/\s*wib$/i, '');
  if (!cleaned) return null;
  const match = /^(\d{1,2})[:.](\d{2})(?:[:.]\d{2})?$/.exec(cleaned);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
};

export const parseFlexibleShift = (
  raw?: string
): 'SHIFT 1' | 'SHIFT 2' | 'SHIFT 3' | 'ALL SHIFT' | null => {
  const cleaned = (raw || '').trim().toUpperCase().replace(/\s+/g, ' ');
  if (!cleaned) return null;

  if (
    cleaned.includes('ALL') ||
    cleaned.includes('1-3') ||
    cleaned.includes('1–3') ||
    cleaned.includes('1 S/D 3') ||
    cleaned.includes('SEMUA') ||
    cleaned === 'HARIAN'
  ) {
    return 'ALL SHIFT';
  }
  if (cleaned === '1' || cleaned === 'S1' || cleaned === 'SHIFT 1' || cleaned === 'SHIFT1' || cleaned === 'PAGI') {
    return 'SHIFT 1';
  }
  if (
    cleaned === '2' ||
    cleaned === 'S2' ||
    cleaned === 'SHIFT 2' ||
    cleaned === 'SHIFT2' ||
    cleaned === 'SIANG' ||
    cleaned === 'SORE'
  ) {
    return 'SHIFT 2';
  }
  if (cleaned === '3' || cleaned === 'S3' || cleaned === 'SHIFT 3' || cleaned === 'SHIFT3' || cleaned === 'MALAM') {
    return 'SHIFT 3';
  }
  return null;
};

export const normalizePasteBoilerUnit = (raw?: string): string => {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (/^(?:boiler\s*(?:fbc\s*)?1|fbc\s*1|1)$/i.test(trimmed)) return 'Boiler FBC 1';
  if (/^(?:boiler\s*(?:fbc\s*)?2|fbc\s*2|2)$/i.test(trimmed)) return 'Boiler FBC 2';
  return trimmed;
};

export const parseFlexibleNumber = (raw?: string): number | null => {
  const cleaned = (raw || '')
    .trim()
    .replace(/\s*(kg|ton|t)\s*$/i, '')
    .replace(/\s+/g, '');

  if (!cleaned || cleaned === '-') return null;

  // Indonesian thousands with optional decimal comma: e.g. "15.500" or "1.250.000,5"
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(cleaned)) {
    const normalized = cleaned.replace(/\./g, '').replace(',', '.');
    const val = Number(normalized);
    return Number.isFinite(val) ? val : null;
  }

  // US thousands with optional decimal dot: e.g. "15,500" or "1,250,000.5"
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(cleaned)) {
    const normalized = cleaned.replace(/,/g, '');
    const val = Number(normalized);
    return Number.isFinite(val) ? val : null;
  }

  // Contains both "." and "," -> last one is decimal separator
  if (cleaned.includes('.') && cleaned.includes(',')) {
    const lastDot = cleaned.lastIndexOf('.');
    const lastComma = cleaned.lastIndexOf(',');
    const normalized =
      lastComma > lastDot
        ? cleaned.replace(/\./g, '').replace(',', '.')
        : cleaned.replace(/,/g, '');
    const val = Number(normalized);
    return Number.isFinite(val) ? val : null;
  }

  // Only comma -> decimal comma (e.g. "18,5")
  if (cleaned.includes(',')) {
    const val = Number(cleaned.replace(',', '.'));
    return Number.isFinite(val) ? val : null;
  }

  const val = Number(cleaned);
  return Number.isFinite(val) ? val : null;
};

const splitRowCells = (line: string): string[] => {
  if (line.includes('\t')) {
    return line.split('\t').map((cell) => cell.trim());
  }
  if (line.includes(';')) {
    return line.split(';').map((cell) => cell.trim().replace(/^"(.*)"$/, '$1'));
  }
  // CSV comma-aware split supporting quoted cells
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
};

const isLikelyHeaderRow = (cells: string[]): boolean => {
  const joined = cells.join(' ').toLowerCase();
  const hasDateKeyword = joined.includes('tanggal') || joined.includes('date') || joined.includes('tgl');
  const hasSecondaryKeyword =
    joined.includes('shift') ||
    joined.includes('unit') ||
    joined.includes('boiler') ||
    joined.includes('qty') ||
    joined.includes('stockpile') ||
    joined.includes('operator');
  return hasDateKeyword && hasSecondaryKeyword;
};

export const parseOutgoingPasteText = (
  rawText: string,
  formatMode: OutgoingPasteFormatMode,
  defaults: OutgoingPasteDefaults
): ParsedOutgoingPasteResult => {
  const rawLines = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n');

  const nonEmptyLines: { lineNo: number; text: string }[] = [];
  rawLines.forEach((line, idx) => {
    if (line.trim().length > 0) {
      nonEmptyLines.push({ lineNo: idx + 1, text: line });
    }
  });

  if (nonEmptyLines.length === 0) {
    return {
      skippedHeader: false,
      rows: [],
      validPayloads: [],
      totalValidKg: 0,
      totalValidTons: 0,
      invalidCount: 0,
    };
  }

  let skippedHeader = false;
  let dataLines = nonEmptyLines;
  const firstCells = splitRowCells(nonEmptyLines[0].text);
  if (isLikelyHeaderRow(firstCells)) {
    skippedHeader = true;
    dataLines = nonEmptyLines.slice(1);
  }

  const parsedRows: ParsedOutgoingPasteRow[] = dataLines.map(({ lineNo, text }) => {
    const cells = splitRowCells(text);
    const errors: string[] = [];

    let rawDate = '';
    let rawTime = '';
    let rawShift = '';
    let rawUnit = '';
    let rawStockpile = '';
    let rawQtyKg = '';
    let rawQtyTon = '';
    let rawEquipment = '';
    let rawOperator = '';
    let rawSupervisor = '';
    let rawNotes = '';

    if (formatMode === 'COMPACT_8') {
      [
        rawDate = '',
        rawShift = '',
        rawUnit = '',
        rawStockpile = '',
        rawQtyKg = '',
        rawEquipment = '',
        rawOperator = '',
        rawNotes = '',
      ] = cells;
    } else {
      [
        rawDate = '',
        rawTime = '',
        rawShift = '',
        rawUnit = '',
        rawStockpile = '',
        rawQtyKg = '',
        rawQtyTon = '',
        rawEquipment = '',
        rawOperator = '',
        rawSupervisor = '',
        rawNotes = '',
      ] = cells;
    }

    const parsedDate = parseFlexibleDateToYmd(rawDate);
    if (!parsedDate) {
      errors.push('Format tanggal tidak valid (gunakan DD/MM/YYYY atau YYYY-MM-DD)');
    }

    const parsedTime = rawTime.trim() ? parseFlexibleTime(rawTime) : defaults.defaultTime;
    if (rawTime.trim() && !parsedTime) {
      errors.push('Format jam tidak valid (contoh: 08:00)');
    }

    const parsedShift = rawShift.trim() ? parseFlexibleShift(rawShift) : defaults.defaultShift;
    if (rawShift.trim() && !parsedShift) {
      errors.push('Shift harus SHIFT 1, SHIFT 2, SHIFT 3, atau ALL SHIFT');
    }

    const destinationUnit = normalizePasteBoilerUnit(rawUnit);
    if (!destinationUnit) {
      errors.push('Unit tujuan wajib diisi (misal: Boiler FBC 1 / Boiler FBC 2)');
    }

    const sourceStockpile = rawStockpile.trim() || defaults.defaultStockpile.trim();
    if (!sourceStockpile) {
      errors.push('Asal stockpile wajib diisi');
    }

    const parsedKgVal = parseFlexibleNumber(rawQtyKg);
    const parsedTonVal = parseFlexibleNumber(rawQtyTon);
    let finalQtyKg = 0;

    if (parsedKgVal !== null && parsedKgVal > 0) {
      finalQtyKg = Math.round(parsedKgVal);
    } else if (parsedTonVal !== null && parsedTonVal > 0) {
      finalQtyKg = Math.round(parsedTonVal * 1000);
    } else {
      errors.push('Qty pengeluaran (Kg) wajib lebih besar dari 0');
    }

    const finalQtyTons = finalQtyKg > 0 ? Number((finalQtyKg / 1000).toFixed(3)) : 0;
    const equipmentUsed = rawEquipment.trim() || defaults.defaultEquipment.trim();
    const operatorName = rawOperator.trim() || defaults.defaultOperator.trim();

    if (!operatorName) {
      errors.push('Nama operator wajib diisi (bisa isi di Excel atau Default Operator)');
    }

    const supervisorName = rawSupervisor.trim();
    const notes = rawNotes.trim();

    const finalDate = parsedDate || '';
    const finalTime = parsedTime || defaults.defaultTime || '08:00';
    const finalShift = parsedShift || defaults.defaultShift;
    const isValid = errors.length === 0;

    return {
      rowIndex: lineNo,
      rawLine: text,
      isValid,
      errors,
      preview: {
        date: finalDate,
        time: finalTime,
        shift: finalShift,
        destinationUnit,
        sourceStockpile,
        quantityKg: finalQtyKg,
        quantityTons: finalQtyTons,
        equipmentUsed,
        operatorName,
        supervisorName,
        notes,
      },
      payload: isValid
        ? {
            date: finalDate,
            time: finalTime,
            shift: finalShift,
            destinationUnit,
            sourceStockpile,
            quantityKg: finalQtyKg,
            quantityTons: finalQtyTons,
            equipmentUsed: equipmentUsed || undefined,
            operatorName,
            supervisorName: supervisorName || undefined,
            notes: notes || undefined,
          }
        : undefined,
    };
  });

  const validPayloads = parsedRows
    .filter((r): r is ParsedOutgoingPasteRow & { payload: NonNullable<ParsedOutgoingPasteRow['payload']> } => r.isValid && Boolean(r.payload))
    .map((r) => r.payload);

  const totalValidKg = validPayloads.reduce((acc, item) => acc + item.quantityKg, 0);
  const totalValidTons = totalValidKg / 1000;
  const invalidCount = parsedRows.filter((r) => !r.isValid).length;

  return {
    skippedHeader,
    rows: parsedRows,
    validPayloads,
    totalValidKg,
    totalValidTons,
    invalidCount,
  };
};
