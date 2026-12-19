import { ArrivalSchedule } from '../types/coal';

export const LEGACY_SCHEDULE_WEIGHT_KG = 30000;
export const DEFAULT_SCHEDULE_WEIGHT_KG = 33000;

/**
 * Merevisi seluruh data jadwal pengiriman yang semula memiliki estimasi berat
 * 30.000 Kg per armada/rit menjadi 33.000 Kg per armada/rit secara otomatis.
 */
export function normalizeSchedulesWeightTo33k(schedules: ArrivalSchedule[]): {
  items: ArrivalSchedule[];
  changedIds: string[];
} {
  const changedIds: string[] = [];
  const now = new Date().toISOString();

  const items = schedules.map((sch) => {
    if (sch.isLocked) return sch;
    const trucks = Math.max(1, Math.round(Number(sch.estimatedTruckCount || 1)));
    const rawKg = Math.round(Number(sch.estimatedTonnage || 0));
    if (rawKg === LEGACY_SCHEDULE_WEIGHT_KG * trucks) {
      changedIds.push(sch.id);
      return {
        ...sch,
        estimatedTonnage: DEFAULT_SCHEDULE_WEIGHT_KG * trucks,
        updatedAt: now,
      };
    }
    return sch;
  });

  return { items, changedIds };
}
