import type {
  VehicleCheckChecklist,
  VehicleCheckMark,
  VehicleCheckPoint,
  VehicleCheckReport,
} from '@/types/database'

export const CAR_DIAGRAM_WIDTH = 100
export const CAR_DIAGRAM_HEIGHT = 136
export const VEHICLE_CHECK_CHECKLIST_COUNT = 5

export type VehicleCheckMarkKind = 'scratch' | 'dent' | 'missing'

export type VehicleCheckZoneId =
  | 'front_bumper'
  | 'hood'
  | 'windshield'
  | 'roof'
  | 'rear_glass'
  | 'trunk'
  | 'rear_bumper'
  | 'left_front'
  | 'left_rear'
  | 'right_front'
  | 'right_rear'
  | 'left_mirror'
  | 'right_mirror'
  | 'wheel_fl'
  | 'wheel_fr'
  | 'wheel_rl'
  | 'wheel_rr'

export interface VehicleCheckZone {
  readonly id: VehicleCheckZoneId
  readonly center: VehicleCheckPoint
  readonly scratchLine: readonly [VehicleCheckPoint, VehicleCheckPoint]
}

export const VEHICLE_CHECK_ZONES: readonly VehicleCheckZone[] = [
  {
    id: 'front_bumper',
    center: { x: 50, y: 19 },
    scratchLine: [
      { x: 36, y: 19 },
      { x: 64, y: 19 },
    ],
  },
  {
    id: 'hood',
    center: { x: 50, y: 34 },
    scratchLine: [
      { x: 38, y: 34 },
      { x: 62, y: 34 },
    ],
  },
  {
    id: 'windshield',
    center: { x: 50, y: 50 },
    scratchLine: [
      { x: 39, y: 50 },
      { x: 61, y: 50 },
    ],
  },
  {
    id: 'roof',
    center: { x: 50, y: 68 },
    scratchLine: [
      { x: 39, y: 68 },
      { x: 61, y: 68 },
    ],
  },
  {
    id: 'rear_glass',
    center: { x: 50, y: 86 },
    scratchLine: [
      { x: 39, y: 86 },
      { x: 61, y: 86 },
    ],
  },
  {
    id: 'trunk',
    center: { x: 50, y: 102 },
    scratchLine: [
      { x: 38, y: 102 },
      { x: 62, y: 102 },
    ],
  },
  {
    id: 'rear_bumper',
    center: { x: 50, y: 117 },
    scratchLine: [
      { x: 36, y: 117 },
      { x: 64, y: 117 },
    ],
  },
  {
    id: 'left_front',
    center: { x: 25, y: 56 },
    scratchLine: [
      { x: 25, y: 47 },
      { x: 25, y: 65 },
    ],
  },
  {
    id: 'left_rear',
    center: { x: 25, y: 82 },
    scratchLine: [
      { x: 25, y: 72 },
      { x: 25, y: 92 },
    ],
  },
  {
    id: 'right_front',
    center: { x: 75, y: 56 },
    scratchLine: [
      { x: 75, y: 47 },
      { x: 75, y: 65 },
    ],
  },
  {
    id: 'right_rear',
    center: { x: 75, y: 82 },
    scratchLine: [
      { x: 75, y: 72 },
      { x: 75, y: 92 },
    ],
  },
  {
    id: 'left_mirror',
    center: { x: 14.5, y: 48 },
    scratchLine: [
      { x: 11, y: 48 },
      { x: 18, y: 48 },
    ],
  },
  {
    id: 'right_mirror',
    center: { x: 85.5, y: 48 },
    scratchLine: [
      { x: 82, y: 48 },
      { x: 89, y: 48 },
    ],
  },
  {
    id: 'wheel_fl',
    center: { x: 20, y: 32 },
    scratchLine: [
      { x: 16, y: 32 },
      { x: 24, y: 32 },
    ],
  },
  {
    id: 'wheel_fr',
    center: { x: 80, y: 32 },
    scratchLine: [
      { x: 76, y: 32 },
      { x: 84, y: 32 },
    ],
  },
  {
    id: 'wheel_rl',
    center: { x: 20, y: 104 },
    scratchLine: [
      { x: 16, y: 104 },
      { x: 24, y: 104 },
    ],
  },
  {
    id: 'wheel_rr',
    center: { x: 80, y: 104 },
    scratchLine: [
      { x: 76, y: 104 },
      { x: 84, y: 104 },
    ],
  },
]

const ZONE_BY_ID = new Map<VehicleCheckZoneId, VehicleCheckZone>(
  VEHICLE_CHECK_ZONES.map((zone) => [zone.id, zone]),
)

export function createZoneVehicleCheckMark(
  zoneId: VehicleCheckZoneId,
  kind: VehicleCheckMarkKind,
): VehicleCheckMark {
  const zone = ZONE_BY_ID.get(zoneId) ?? VEHICLE_CHECK_ZONES[0]!
  return createPointVehicleCheckMark(zone.center, kind)
}

export function createPointVehicleCheckMark(
  point: VehicleCheckPoint,
  kind: VehicleCheckMarkKind,
): VehicleCheckMark {
  const y = clampCoord(point.y, CAR_DIAGRAM_HEIGHT)
  if (kind === 'scratch') {
    const cx = clampCoord(
      Math.min(CAR_DIAGRAM_WIDTH - 4.5, Math.max(4.5, point.x)),
      CAR_DIAGRAM_WIDTH,
    )
    return {
      kind: 'scratch',
      points: [
        { x: clampCoord(cx - 4.5, CAR_DIAGRAM_WIDTH), y },
        { x: clampCoord(cx + 4.5, CAR_DIAGRAM_WIDTH), y },
      ],
    }
  }
  return {
    kind,
    x: clampCoord(point.x, CAR_DIAGRAM_WIDTH),
    y,
  }
}

export function getVehicleCheckMarkAnchor(mark: VehicleCheckMark): VehicleCheckPoint {
  if (mark.kind === 'dent' || mark.kind === 'missing') {
    return { x: mark.x, y: mark.y }
  }
  if (mark.points.length === 0) return { x: 50, y: 68 }
  const first = mark.points[0]!
  const last = mark.points[mark.points.length - 1] ?? first
  return {
    x: (first.x + last.x) / 2,
    y: (first.y + last.y) / 2,
  }
}

export function findZoneForVehicleCheckPoint(point: VehicleCheckPoint): VehicleCheckZoneId | null {
  const { x, y } = point

  // Wheels and mirrors first (they sit on top of doors/fenders).
  if (Math.hypot(x - 20, y - 32) <= 7) return 'wheel_fl'
  if (Math.hypot(x - 80, y - 32) <= 7) return 'wheel_fr'
  if (Math.hypot(x - 20, y - 104) <= 7) return 'wheel_rl'
  if (Math.hypot(x - 80, y - 104) <= 7) return 'wheel_rr'
  if (x <= 20 && y >= 40 && y <= 56) return 'left_mirror'
  if (x >= 80 && y >= 40 && y <= 56) return 'right_mirror'

  // Wide front/rear/top panels.
  if (y <= 24) return 'front_bumper'
  if (y >= 112) return 'rear_bumper'
  if (x >= 22 && x <= 78 && y > 24 && y < 44) return 'hood'
  if (x >= 30 && x <= 70 && y >= 44 && y < 56) return 'windshield'
  if (x >= 30 && x <= 70 && y >= 56 && y < 80) return 'roof'
  if (x >= 30 && x <= 70 && y >= 80 && y < 92) return 'rear_glass'
  if (x >= 22 && x <= 78 && y >= 92 && y < 112) return 'trunk'

  // Side panels / doors.
  if (x < 30 && y < 68) return 'left_front'
  if (x < 30 && y >= 68) return 'left_rear'
  if (x > 70 && y < 68) return 'right_front'
  if (x > 70 && y >= 68) return 'right_rear'

  let bestId: VehicleCheckZoneId | null = null
  let bestDist = Infinity
  for (const zone of VEHICLE_CHECK_ZONES) {
    const dist = Math.hypot(x - zone.center.x, y - zone.center.y)
    if (dist < bestDist) {
      bestDist = dist
      bestId = zone.id
    }
  }
  return bestDist <= 28 ? bestId : null
}

export function findZoneForVehicleCheckMark(mark: VehicleCheckMark): VehicleCheckZoneId | null {
  return findZoneForVehicleCheckPoint(getVehicleCheckMarkAnchor(mark))
}

const WIDE_HORIZONTAL_ZONES: ReadonlySet<VehicleCheckZoneId> = new Set([
  'front_bumper',
  'hood',
  'windshield',
  'roof',
  'rear_glass',
  'trunk',
  'rear_bumper',
])

export function getVehicleCheckPointSide(
  zoneId: VehicleCheckZoneId | null,
  point: VehicleCheckPoint,
): 'left' | 'right' | null {
  if (!zoneId || !WIDE_HORIZONTAL_ZONES.has(zoneId)) return null
  if (point.x <= 42) return 'left'
  if (point.x >= 58) return 'right'
  return null
}

export function removeNearestVehicleCheckMark(
  marks: ReadonlyArray<VehicleCheckMark>,
  point: VehicleCheckPoint,
  maxDistance = 12,
): ReadonlyArray<VehicleCheckMark> {
  let closestIndex = -1
  let closestDistance = maxDistance
  for (let i = 0; i < marks.length; i += 1) {
    const anchor = getVehicleCheckMarkAnchor(marks[i]!)
    const distance = Math.hypot(anchor.x - point.x, anchor.y - point.y)
    if (distance <= closestDistance) {
      closestDistance = distance
      closestIndex = i
    }
  }
  if (closestIndex < 0) return marks
  return marks.filter((_, index) => index !== closestIndex)
}

export function applyPointVehicleCheckMark(
  marks: ReadonlyArray<VehicleCheckMark>,
  point: VehicleCheckPoint,
  action: VehicleCheckMarkKind | 'clear',
): ReadonlyArray<VehicleCheckMark> {
  if (action === 'clear') {
    return removeNearestVehicleCheckMark(marks, point)
  }
  return [...marks, createPointVehicleCheckMark(point, action)]
}

export function applyZoneVehicleCheckMark(
  marks: ReadonlyArray<VehicleCheckMark>,
  zoneId: VehicleCheckZoneId,
  action: VehicleCheckMarkKind | 'clear',
): ReadonlyArray<VehicleCheckMark> {
  const existing = marks.find((mark) => findZoneForVehicleCheckMark(mark) === zoneId) ?? null
  const remaining = marks.filter((mark) => findZoneForVehicleCheckMark(mark) !== zoneId)
  if (action === 'clear' || existing?.kind === action) {
    return remaining
  }
  return [...remaining, createZoneVehicleCheckMark(zoneId, action)]
}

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
