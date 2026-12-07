export function minDayWidthFor(dayCount: number): number {
  if (dayCount <= 1) return 680
  if (dayCount <= 3) return 220
  if (dayCount <= 7) return 102
  if (dayCount <= 14) return 76
  return 56
}

export const LANE_HEIGHT = 56
export const VEHICLE_COLUMN_WIDTH = 196
