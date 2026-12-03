export const DAY_WIDTH: Readonly<Record<number, number>> = {}

export function minDayWidthFor(dayCount: number): number {
  if (dayCount <= 1) return 720
  if (dayCount <= 7) return 168
  if (dayCount <= 14) return 96
  return 56
}

export const LANE_HEIGHT = 56
export const VEHICLE_COLUMN_WIDTH = 236
