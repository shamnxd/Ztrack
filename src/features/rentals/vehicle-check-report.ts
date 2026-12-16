import type {
  VehicleCheckChecklist,
  VehicleCheckMark,
  VehicleCheckPoint,
  VehicleCheckReport,
} from '@/types/database'

export const CAR_DIAGRAM_WIDTH = 100
export const CAR_DIAGRAM_HEIGHT = 136
export const VEHICLE_CHECK_CHECKLIST_COUNT = 5

export type { VehicleCheckChecklist, VehicleCheckMark, VehicleCheckPoint, VehicleCheckReport }

function clampCoord(value: number, max: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.round(Math.min(max, Math.max(0, value)) * 10) / 10
}

function normalizeMark(raw: unknown): VehicleCheckMark | null {
  if (!raw || typeof raw !== 'object') return null
  const entry = raw as Record<string, unknown>
  const kind = entry.kind
  if (kind === 'dent' || kind === 'missing') {
    if (typeof entry.x !== 'number' || typeof entry.y !== 'number') return null
    return {
      kind,
      x: clampCoord(entry.x, CAR_DIAGRAM_WIDTH),
      y: clampCoord(entry.y, CAR_DIAGRAM_HEIGHT),
    }
  }
  if (kind === 'scratch' && Array.isArray(entry.points)) {
    const points: VehicleCheckPoint[] = []
    for (const pt of entry.points) {
      if (!pt || typeof pt !== 'object') continue
      const rec = pt as Record<string, unknown>
      if (typeof rec.x === 'number' && typeof rec.y === 'number') {
        points.push({
          x: clampCoord(rec.x, CAR_DIAGRAM_WIDTH),
          y: clampCoord(rec.y, CAR_DIAGRAM_HEIGHT),
        })
      }
    }
    if (points.length === 0) return null
    return { kind: 'scratch', points }
  }
  return null
}

function normalizeMarksList(raw: unknown): ReadonlyArray<VehicleCheckMark> {
  if (!Array.isArray(raw)) return []
  const marks: VehicleCheckMark[] = []
  for (const item of raw) {
    const parsed = normalizeMark(item)
    if (parsed) marks.push(parsed)
  }
  return marks
}

export function emptyVehicleCheckReport(): VehicleCheckReport {
  return {
    out_marks: [],
    in_marks: [],
    checklist: [false, false, false, false, false],
  }
}

export function normalizeVehicleCheckReport(raw: unknown): VehicleCheckReport {
  if (!raw || typeof raw !== 'object') {
    return emptyVehicleCheckReport()
  }
  const obj = raw as Record<string, unknown>
  const rawChecklist = Array.isArray(obj.checklist) ? obj.checklist : []
  const checklist: VehicleCheckChecklist = [
    Boolean(rawChecklist[0]),
    Boolean(rawChecklist[1]),
    Boolean(rawChecklist[2]),
    Boolean(rawChecklist[3]),
    Boolean(rawChecklist[4]),
  ]
  return {
    out_marks: normalizeMarksList(obj.out_marks),
    in_marks: normalizeMarksList(obj.in_marks),
    checklist,
  }
}

export function hasVehicleCheckReportData(report: VehicleCheckReport | null | undefined): boolean {
  if (!report) return false
  return (
    report.out_marks.length > 0 ||
    report.in_marks.length > 0 ||
    report.checklist.some((checked) => checked)
  )
}

export function vehicleCheckPointsToSvgPath(points: ReadonlyArray<VehicleCheckPoint>): string {
  if (points.length === 0) return ''
  const [first, ...rest] = points
  if (!first) return ''
  if (rest.length === 0) {
    const x2 = clampCoord(first.x + 0.1, CAR_DIAGRAM_WIDTH)
    return `M ${first.x} ${first.y} L ${x2} ${first.y}`
  }
  return `M ${first.x} ${first.y} ${rest.map((pt) => `L ${pt.x} ${pt.y}`).join(' ')}`
}
