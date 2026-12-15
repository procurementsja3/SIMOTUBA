import { formatGarCalorieDisplay } from './garCalorieUtils';

export const DEFAULT_STOCKPILE_NAME = 'Gudang Batubara';

export const formatStockpileLocation = (location?: string | null): string => {
  const trimmed = (location || '').trim();
  if (!trimmed) return DEFAULT_STOCKPILE_NAME;
  const cleaned = trimmed
    .replace(/stockpile\s+utama/gi, DEFAULT_STOCKPILE_NAME)
    .replace(/\s*[-–—]\s*A1\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return cleaned || DEFAULT_STOCKPILE_NAME;
};

export const formatStockpileWithPoCalorie = (
  location?: string | null,
  calorieMin?: number | null
): string => {
  const normalizedLocation = formatStockpileLocation(location);
  const cleanLocation =
    normalizedLocation
      .replace(/\s*\((?:low|medium|high)\s+calorie\)\s*$/i, '')
      .trim() || DEFAULT_STOCKPILE_NAME;

  const calDisplay = formatGarCalorieDisplay(calorieMin);
  if (calDisplay && calDisplay !== '-') {
    return `${cleanLocation} / GAR ${calDisplay} kcal`;
  }
  return normalizedLocation;
};
