// The hospital building: one definition used by RFID tracking (server) and route drawing (browser).
export type ZoneKind = 'care' | 'open' | 'transit' | 'restricted'
export interface Zone {
  id: string; name: string; short: string; floor: number; kind: ZoneKind
  x: number; y: number; w: number; h: number; door: [number, number]; reader: string
}
export const FLOORS = ['Ground floor', 'First floor', 'Second floor']
export const PLAN = { w: 1000, h: 560, corridorY: 280 }

const room = (id: string, name: string, short: string, floor: number, kind: ZoneKind, x: number, w: number, top: boolean, n: number): Zone => ({
  id, name, short, floor, kind, x, y: top ? 30 : 325, w, h: 205, door: [x + w / 2, top ? 235 : 325], reader: `GW-${floor}${String(n).padStart(2, '0')}`,
})

export const ZONES: Zone[] = [
  { id: 'ENTRANCE', name: 'Main entrance', short: 'Entrance', floor: 0, kind: 'transit', x: 440, y: 325, w: 120, h: 205, door: [500, 325], reader: 'GW-001' },
  room('LAB', 'Laboratory', 'Laboratory', 0, 'care', 30, 270, true, 2),
  room('OPD', 'Outpatient department (OPD)', 'OPD', 0, 'care', 315, 370, true, 3),
  room('EMERGENCY', 'Emergency', 'Emergency', 0, 'open', 700, 270, true, 4),
  room('PHARM_C', 'Central pharmacy', 'Central pharmacy', 0, 'open', 30, 230, false, 5),
  room('RECEPTION', 'Reception and registration', 'Reception', 0, 'open', 275, 150, false, 6),
  room('HELP', 'Help desk and waiting', 'Help desk', 0, 'open', 575, 165, false, 7),
  room('CAFE', 'Cafeteria', 'Cafeteria', 0, 'open', 755, 215, false, 8),
  room('RADIOLOGY', 'Radiology and imaging', 'Radiology', 1, 'care', 30, 380, true, 1),
  room('DAYCARE', 'Daycare chemotherapy', 'Daycare', 1, 'care', 425, 300, true, 2),
  room('BLOOD', 'Blood bank', 'Blood bank', 1, 'care', 740, 230, true, 3),
  room('RADIATION', 'Radiation oncology', 'Radiation', 1, 'care', 30, 380, false, 4),
  room('PHARM_1', 'Satellite pharmacy 1', 'Pharmacy 1', 1, 'open', 425, 220, false, 5),
  room('PROCEDURE', 'Procedures and endoscopy', 'Procedures', 1, 'care', 660, 310, false, 6),
  room('IPD', 'Inpatient wards (IPD)', 'IPD wards', 2, 'care', 30, 600, true, 1),
  room('PHARM_2', 'Satellite pharmacy 2', 'Pharmacy 2', 2, 'open', 645, 325, true, 2),
  room('ICU', 'Intensive care unit (ICU)', 'ICU', 2, 'restricted', 30, 490, false, 3),
  room('OT', 'Operation theatres (OT)', 'OT', 2, 'restricted', 535, 435, false, 4),
]
export const zoneById = (id: string | null | undefined) => ZONES.find(z => z.id === id)
export const zoneByReader = (r: string) => ZONES.find(z => z.reader === r)

/** The spot just inside a room's door, where routes start and end. */
export const insideY = (z: Zone) => z.y > PLAN.corridorY ? z.door[1] + 48 : z.door[1] - 52

export interface Pt { floor: number; x: number; y: number }
export interface Step { text: string; floor: number; icon: 'start' | 'straight' | 'left' | 'right' | 'lift' | 'arrive' }
export interface Route { points: Pt[]; steps: Step[]; metres: number; minutes: number; from: string; to: string }
export const LIFTS = [{ name: 'Lift A', x: 12 }, { name: 'Lift B', x: 988 }]
const METRES_PER_UNIT = 0.08

/** Shortest walking route. All rooms open on one corridor per floor, so only the choice of lift varies. */
export function findRoute(fromId: string, toId: string): Route | null {
  const a = zoneById(fromId), b = zoneById(toId)
  if (!a || !b) return null
  const cy = PLAN.corridorY
  if (a.id === b.id) return { points: [], steps: [{ text: `You are at ${b.name}`, floor: b.floor, icon: 'arrive' }], metres: 0, minutes: 0, from: a.id, to: b.id }
  const inside = (z: Zone): Pt => ({ floor: z.floor, x: z.door[0], y: insideY(z) })
  const pts: Pt[] = [inside(a), { floor: a.floor, x: a.door[0], y: cy }]
  const steps: Step[] = [{ text: `Leave ${a.id === 'ENTRANCE' ? 'the main entrance' : a.name}`, floor: a.floor, icon: 'start' }]
  // Heading 'up' the plan means leaving a room on the bottom row.
  const turn = (fromBottomRow: boolean, goingRight: boolean) => (fromBottomRow === goingRight ? 'right' : 'left') as 'left' | 'right'
  const isBottom = (z: Zone) => z.y > cy
  const m = (u: number) => Math.max(1, Math.round(u * METRES_PER_UNIT))
  let units = Math.abs(pts[0].y - cy), lifts = 0
  const walk = (floor: number, x0: number, x1: number, leaving: Zone | null) => {
    if (x0 === x1) return
    const right = x1 > x0
    if (leaving) { const t = turn(isBottom(leaving), right); steps.push({ text: `Turn ${t} and walk ${m(Math.abs(x1 - x0))} m along the corridor`, floor, icon: t }) }
    else steps.push({ text: `Leave the lift and walk ${m(Math.abs(x1 - x0))} m along the corridor`, floor, icon: 'straight' })
    units += Math.abs(x1 - x0)
  }
  const enter = (x0: number) => {
    const x1 = b.door[0]
    if (x0 === x1) steps.push({ text: `Go straight across into ${b.name}`, floor: b.floor, icon: 'arrive' })
    else { const right = x1 > x0, t = isBottom(b) === right ? 'right' : 'left'; steps.push({ text: `${b.name} is on your ${t}`, floor: b.floor, icon: 'arrive' }) }
  }
  if (a.floor === b.floor) {
    walk(a.floor, a.door[0], b.door[0], a)
    enter(a.door[0])
  } else {
    const lift = [...LIFTS].sort((p, q) => (Math.abs(p.x - a.door[0]) + Math.abs(p.x - b.door[0])) - (Math.abs(q.x - a.door[0]) + Math.abs(q.x - b.door[0])))[0]
    walk(a.floor, a.door[0], lift.x, a)
    pts.push({ floor: a.floor, x: lift.x, y: cy }, { floor: b.floor, x: lift.x, y: cy })
    steps.push({ text: `Take ${lift.name} to the ${FLOORS[b.floor].toLowerCase()}`, floor: a.floor, icon: 'lift' })
    walk(b.floor, lift.x, b.door[0], null)
    enter(lift.x)
    lifts = 1
  }
  pts.push({ floor: b.floor, x: b.door[0], y: cy }, inside(b))
  units += Math.abs(inside(b).y - cy)
  const metres = Math.round(units * METRES_PER_UNIT)
  return { points: pts, steps, metres, minutes: Math.max(1, Math.round(metres / 45 + lifts * 1.5)), from: a.id, to: b.id }
}
