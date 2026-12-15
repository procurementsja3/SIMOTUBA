import { PurchaseOrder } from '../types/coal';

export const GAR_CALORIE_OPTIONS = [
  '5200-5500',
  '5600-5800',
  '6100-6300',
] as const;

export type GarCalorieRange = (typeof GAR_CALORIE_OPTIONS)[number];

const GAR_RANGE_TO_MIN_MAP: Record<GarCalorieRange, number> = {
  '5200-5500': 5200,
  '5600-5800': 5600,
  '6100-6300': 6100,
};

export function isGarCalorieRange(val: unknown): val is GarCalorieRange {
  return typeof val === 'string' && (GAR_CALORIE_OPTIONS as readonly string[]).includes(val);
}

export function parseGarCalorieMin(rangeOrValue: string | number | undefined | null): number {
  if (typeof rangeOrValue === 'number' && Number.isFinite(rangeOrValue) && rangeOrValue > 0) {
    return rangeOrValue;
  }
  const normalized = String(rangeOrValue || '').trim();
  if (isGarCalorieRange(normalized)) {
    return GAR_RANGE_TO_MIN_MAP[normalized];
  }
  const match = normalized.match(/^(\d{4})/);
  if (match) {
    const parsed = Number(match[1]);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 5200;
}

export function getGarCalorieRangeFromMin(calorieMin?: number | null): GarCalorieRange | '' {
  const num = Number(calorieMin);
  if (!Number.isFinite(num) || num <= 0) return '';
  if (num >= 5200 && num <= 5599) return '5200-5500';
  if (num >= 5600 && num <= 6099) return '5600-5800';
  if (num >= 6100) return '6100-6300';
  return '';
}

export function formatGarCalorieDisplay(calorieMin?: number | null): string {
  const mappedRange = getGarCalorieRangeFromMin(calorieMin);
  if (mappedRange) return mappedRange;
  const num = Number(calorieMin);
  if (Number.isFinite(num) && num > 0) {
    return `${num}`;
  }
  return '-';
}

const REVISED_PO_GAR_TARGETS: Record<string, number> = {
  '4T260689': 5600,
  '4T260690': 5600,
  '4T260746': 5600,
  '4T260747': 5600,
};

/**
 * Merevisi spesifikasi GAR/Kalori untuk PO target (4T260689, 4T260690, 4T260746 & 4T260747)
 * dari nilai default lama (< 5200, misal 4200) menjadi rentang 5600-5800 (calorieMin = 5600),
 * tanpa menimpa jika admin di kemudian hari mengubahnya ke opsi GAR resmi lainnya (>= 5200).
 */
export function revisePoGarCalorieTargets(pos: PurchaseOrder[]): {
  items: PurchaseOrder[];
  changedIds: string[];
} {
  const changedIds: string[] = [];
  const now = new Date().toISOString();
  const items = pos.map((po) => {
    const normalizedPo = (po.poNumber || '').trim().toUpperCase();
    const targetMin = REVISED_PO_GAR_TARGETS[normalizedPo];
    if (!targetMin) return po;

    const currentCalorie = Number(po.specs?.calorieMin ?? 0);
    if (!currentCalorie || currentCalorie < 5200) {
      changedIds.push(po.id);
      return {
        ...po,
        specs: {
          calorieMin: targetMin,
          moistureMax: po.specs?.moistureMax ?? 34.0,
          ashMax: po.specs?.ashMax ?? 8.0,
          sulfurMax: po.specs?.sulfurMax ?? 0.8,
          hgiMin: po.specs?.hgiMin ?? 45,
        },
        updatedAt: now,
      };
    }
    return po;
  });

  return { items, changedIds };
}

