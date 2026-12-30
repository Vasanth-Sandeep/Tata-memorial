import { useEffect, useRef } from 'react'
import { Ambulance, BedDouble, Coffee, Droplets, DoorOpen, FlaskConical, HeartPulse, Info, Pill, Radiation, Scan, Scissors, Stethoscope, Syringe, UserRound, ClipboardList, Microscope, type LucideIcon } from 'lucide-react'
import { FLOORS, insideY, LIFTS, PLAN, ZONES, zoneById, type Route } from '../../shared/map.ts'
import { cx } from './kit.tsx'
export const ZICON: Record<string, LucideIcon> = { ENTRANCE: DoorOpen, LAB: FlaskConical, OPD: Stethoscope, EMERGENCY: Ambulance, PHARM_C: Pill, PHARM_1: Pill, PHARM_2: Pill, RECEPTION: ClipboardList, HELP: Info, CAFE: Coffee, RADIOLOGY: Scan, DAYCARE: Syringe, BLOOD: Droplets, RADIATION: Radiation, PROCEDURE: Microscope, IPD: BedDouble, ICU: HeartPulse, OT: Scissors }

interface Props { floor: number; onFloor?: (f: number) => void; route?: Route | null; you?: string | null; wrong?: boolean; to?: string | null; counts?: Record<string, { n: number; bad: number }>; onZone?: (id: string) => void; selected?: string | null; floorNote?: (f: number) => string | null }
export function FloorMap({ floor, onFloor, route, you, wrong, to, counts, onZone, selected, floorNote }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const pts = route?.points.filter(p => p.floor === floor) ?? []
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ')
  const focus = pts[0]?.x ?? zoneById(you)?.door[0] ?? 500
  useEffect(() => { const b = box.current; if (b) b.scrollLeft = focus / 1000 * b.scrollWidth - b.clientWidth / 2 }, [floor, focus])
  const here = zoneById(you)
  return <div className="floormap">
    {onFloor && <div className="floors" role="group" aria-label="Floor">{FLOORS.map((f, i) => <button key={f} type="button" aria-pressed={i === floor} onClick={() => onFloor(i)}>{f}{floorNote?.(i) && <em>{floorNote(i)}</em>}</button>)}</div>}
    <div className="plan" ref={box} tabIndex={0} aria-label={`${FLOORS[floor]} plan`}>
      <svg viewBox={`-6 0 ${PLAN.w + 12} ${PLAN.h}`} role="img" aria-label={`Map of the ${FLOORS[floor].toLowerCase()}${to && zoneById(to)?.floor === floor ? `, showing the way to ${zoneById(to)!.name}` : ''}`}>
        <defs><pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" fill="none" stroke="#DCEAF5" strokeWidth="1" /></pattern></defs>
        <rect x="-4" y="12" width="1008" height="536" rx="16" className="m-building" /><rect x="-4" y="12" width="1008" height="536" rx="16" fill="url(#grid)" />
        <rect x="-3" y="236" width="1006" height="88" className="m-corridor" />
        {LIFTS.map((l, i) => <g key={l.name}><rect x={i ? 976 : 0} y="244" width="24" height="72" rx="4" className="m-lift" /><path d={`M${i ? 988 : 12} 262 l-5 7 h10z M${i ? 988 : 12} 298 l-5 -7 h10z`} fill="#fff" /><text x={i ? 966 : 34} y="286" textAnchor={i ? 'end' : 'start'} className="m-small">{l.name}</text></g>)}
        {ZONES.filter(z => z.floor === floor).map(z => {
          const I = ZICON[z.id], c = counts?.[z.id], bottom = z.y > 280, mid = z.x + z.w / 2
          const state = you === z.id ? (wrong ? 'wrong' : 'here') : to === z.id ? 'dest' : selected === z.id ? 'sel' : ''
          const ty = bottom ? z.y + 150 : z.y + 72
          return <g key={z.id} className={cx('m-room', state, onZone && 'click')} {...(onZone && { role: 'button', tabIndex: 0, 'aria-label': `${z.name}${c ? `, ${c.n} patients` : ''}`, onClick: () => onZone(z.id), onKeyDown: (e: any) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onZone(z.id) } } })}>
            <rect x={z.x} y={z.y} width={z.w} height={z.h} rx="6" className="m-wall" />
            <Furniture id={z.id} x={z.x} y={bottom ? z.y + z.h - 26 : z.y + 8} w={z.w} />
            <rect x={z.door[0] - 17} y={z.door[1] - 3} width="34" height="6" className="m-door" />
            <I x={mid - 13} y={ty - 48} width={26} height={26} className="m-icon" aria-hidden />
            <text x={mid} y={ty} textAnchor="middle" className="m-name">{z.short}</text>
            {c && c.n > 0 && <g transform={`translate(${mid} ${bottom ? ty - 72 : ty + 34})`}><rect x="-25" y="-15" width="50" height="28" rx="14" className={c.bad ? 'm-count bad' : 'm-count'} /><text y="6" textAnchor="middle" className="m-countn">{c.n}</text></g>}
          </g>
        })}
        {pts.length > 1 && <g key={d}><path d={d} className="m-route-bg" /><path d={d} className="m-route" pathLength={100} /><circle r="8" className="m-walker"><animateMotion dur={`${Math.max(3, pts.length * 1.1)}s`} repeatCount="indefinite" path={d} /></circle></g>}
        {here?.floor === floor && <g transform={`translate(${here.door[0]} ${insideY(here)})`} className={cx('m-you', wrong && 'wrong')}><circle r="26" className="m-pulse" /><circle r="17" /><UserRound x={-10} y={-10} width={20} height={20} color="#fff" /></g>}
        {to && zoneById(to)?.floor === floor && to !== you && (() => { const z = zoneById(to)!; return <g transform={`translate(${z.door[0]} ${insideY(z)})`} className="m-pin"><path d="M0 0C-16-20-20-28-20-37a20 20 0 0 1 40 0C20-28 16-20 0 0Z" /><circle cy="-37" r="7.500" fill="#fff" /></g> })()}
      </svg>
    </div>
  </div>
}
/** Light outlines that make each room recognisable on the plan. */
function Furniture({ id, x, y, w }: { id: string; x: number; y: number; w: number }) {
  const beds = ['IPD', 'ICU', 'DAYCARE', 'EMERGENCY'].includes(id), shelf = id.startsWith('PHARM') || id === 'BLOOD' || id === 'LAB', seats = ['HELP', 'CAFE', 'OPD', 'RECEPTION'].includes(id)
  const step = beds ? 34 : shelf ? 40 : 22, n = Math.floor((w - 24) / step), off = x + (w - n * step) / 2
  if (!beds && !shelf && !seats) return null
  return <g className="m-furn">{Array.from({ length: n }, (_, i) => beds ? <g key={i}><rect x={off + i * step + 7} y={y} width="20" height="18" rx="2" /><path d={`M${off + i * step + 7} ${y + 5}h20`} /></g> : shelf ? <rect key={i} x={off + i * step + 3} y={y + 3} width="34" height="9" rx="1" /> : <circle key={i} cx={off + i * step + 11} cy={y + 8} r="4.500" />)}</g>
}
