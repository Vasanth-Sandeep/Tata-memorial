import { all, audit, fail, get, now, run, tx, type Row } from './db.ts'
import { notifyPatient, notifyRole, publish } from './live.ts'
import type { Me } from './auth.ts'

export interface Vitals { hr: number; spo2: number; sys: number; dia: number; rr: number; temp: number }
type Mode = 'steady' | 'worsening' | 'recovering'
interface Sim { patientId: number; base: Vitals; v: Vitals; mode: Mode; since: number; ok: Record<string, number>; history: (Vitals & { at: string })[] }
export const DEFAULT_LIMITS = { hr: [50, 120], spo2: [92, 100], sys: [90, 160], rr: [10, 28], temp: [35.5, 38.5] } as Record<string, [number, number]>
const LABEL: Record<string, [string, string]> = { hr: ['Heart rate', 'bpm'], spo2: ['Oxygen (SpO2)', '%'], sys: ['Systolic pressure', 'mmHg'], rr: ['Breathing rate', '/min'], temp: ['Temperature', '°C'] }
const BAD: Vitals = { hr: 136, spo2: 86, sys: 84, dia: 50, rr: 33, temp: 38.9 }
const sims = new Map<number, Sim>()
const KEYS = ['hr', 'spo2', 'sys', 'dia', 'rr', 'temp'] as const
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n))
const NOISE: Vitals = { hr: 1.1, spo2: 0.25, sys: 1.1, dia: 0.8, rr: 0.4, temp: 0.02 }

function step(s: Sim) {
  const target = s.mode === 'worsening' ? BAD : s.base, pull = s.mode === 'steady' ? 0.12 : 0.055
  for (const k of KEYS) s.v[k] += (target[k] - s.v[k]) * pull + (Math.random() - 0.5) * 2 * NOISE[k]
  s.v.spo2 = clamp(s.v.spo2, 60, 100)
  if (s.mode === 'recovering' && Math.abs(s.v.spo2 - s.base.spo2) < 0.6 && Math.abs(s.v.hr - s.base.hr) < 4) s.mode = 'steady'
}
const shown = (v: Vitals): Vitals => ({ hr: Math.round(v.hr), spo2: Math.round(v.spo2), sys: Math.round(v.sys), dia: Math.round(v.dia), rr: Math.round(v.rr), temp: Math.round(v.temp * 10) / 10 })
function sim(bed: Row): Sim {
  let s = sims.get(bed.bed)
  if (!s || s.patientId !== bed.patient_id) {
    const r = (n: number) => ((bed.patient_id * 7919 + n * 104729) % 100) / 100
    const base: Vitals = { hr: 72 + r(1) * 24, spo2: 95.5 + r(2) * 3, sys: 112 + r(3) * 22, dia: 68 + r(4) * 12, rr: 14 + r(5) * 7, temp: 36.6 + r(6) * 0.9 }
    s = { patientId: bed.patient_id, base, v: { ...base }, mode: 'steady', since: Date.now(), ok: {}, history: [] }
    for (let i = 90; i > 0; i--) { for (let j = 0; j < 3; j++) step(s); s.history.push({ ...shown(s.v), at: new Date(Date.now() - i * 10000).toISOString() }) }
    sims.set(bed.bed, s)
  }
  return s
}
const occupied = () => all('SELECT * FROM icu_beds WHERE patient_id IS NOT NULL')
const outside = (v: number, [lo, hi]: [number, number]) => v < lo || v > hi
export function levelOf(v: Vitals, limits: Record<string, [number, number]>) {
  let lvl: 'stable' | 'caution' | 'critical' = 'stable'
  for (const k of Object.keys(limits)) {
    const x = (v as any)[k] as number, [lo, hi] = limits[k]
    if (outside(x, limits[k])) lvl = lvl === 'critical' || severe(k, x, lo, hi) ? 'critical' : 'caution'
  }
  return lvl
}
const severe = (k: string, x: number, lo: number, hi: number) => k === 'spo2' ? x <= lo - 3 : k === 'temp' ? x >= hi + 1 || x <= lo - 1 : x > hi * 1.08 || x < lo * 0.93

function check(bed: Row, s: Sim) {
  const limits = JSON.parse(bed.limits), v = shown(s.v)
  for (const k of Object.keys(limits)) {
    const x = (v as any)[k] as number, open = get('SELECT * FROM icu_alerts WHERE bed=? AND patient_id=? AND vital=? AND cleared_at IS NULL', bed.bed, bed.patient_id, k)
    if (outside(x, limits[k])) {
      s.ok[k] = 0
      const level = severe(k, x, ...(limits[k] as [number, number])) ? 'critical' : 'caution'
      if (!open) {
        const [name, unit] = LABEL[k], msg = `${name} ${x} ${unit} is ${x < limits[k][0] ? 'below' : 'above'} the limit of ${x < limits[k][0] ? limits[k][0] : limits[k][1]}`
        run('INSERT INTO icu_alerts(bed,patient_id,vital,value,message,level,at) VALUES(?,?,?,?,?,?,?)', bed.bed, bed.patient_id, k, x, msg, level, now())
        for (const r of ['nurse', 'doctor', 'staff']) notifyRole(r, 'icu', 'danger', `ICU bed ${bed.bed}`, msg)
        publish('icu', { staffOnly: true })
      } else if (level === 'critical' && open.level !== 'critical') { run(`UPDATE icu_alerts SET level='critical', value=?, ack_by=NULL, ack_at=NULL WHERE id=?`, x, open.id); publish('icu', { staffOnly: true }) }
    } else if (open && (s.ok[k] = (s.ok[k] ?? 0) + 1) >= 5) { run('UPDATE icu_alerts SET cleared_at=? WHERE id=?', now(), open.id); publish('icu', { staffOnly: true }) }
  }
}
let ticks = 0
export function tick() {
  ticks++
  const beds = occupied(), out: Row = {}
  for (const b of beds) {
    const s = sim(b); step(s); const v = shown(s.v)
    out[b.bed] = { ...v, level: levelOf(v, JSON.parse(b.limits)) }
    if (ticks % 5 === 0) { s.history.push({ ...v, at: now() }); if (s.history.length > 90) s.history.shift() }
    if (ticks % 150 === 0) chart(b.patient_id, v)
    check(b, s)
    publish('vitals', { patientId: b.patient_id, patientOnly: true, data: { ...v, level: out[b.bed].level } })
  }
  publish('vitals', { staffOnly: true, data: out })
}
export const chart = (pid: number, v: Vitals, at = now()) => run('INSERT INTO icu_vitals(patient_id,at,hr,spo2,sys,dia,rr,temp) VALUES(?,?,?,?,?,?,?,?)', pid, at, v.hr, v.spo2, v.sys, v.dia, v.rr, v.temp)
/** Forgets the simulated readings, after the sample data is rebuilt. */
export const forgetSims = () => sims.clear()
export const startIcu = () => setInterval(tick, 2000)

const BED_SQL = `SELECT i.*, p.name patient, p.uhid, p.dob, p.sex, p.blood_group, p.allergies, u.name doctor FROM icu_beds i LEFT JOIN patients p ON p.id=i.patient_id LEFT JOIN users u ON u.id=i.doctor_id`
const withLive = (b: Row) => { const limits = JSON.parse(b.limits); if (!b.patient_id) return { ...b, limits, vitals: null, level: 'empty' }; const s = sim(b), v = shown(s.v); return { ...b, limits, vitals: v, level: levelOf(v, limits), mode: s.mode } }
export const ward = () => ({ beds: all(`${BED_SQL} ORDER BY bed`).map(withLive), alerts: all(`SELECT a.*, p.name patient FROM icu_alerts a JOIN patients p ON p.id=a.patient_id WHERE cleared_at IS NULL ORDER BY (level='critical') DESC, id DESC`) })
export function bedDetail(bed: number) {
  const b = get(`${BED_SQL} WHERE bed=?`, bed) ?? fail('Bed not found.', 404)
  if (!b.patient_id) return { ...withLive(b), history: [], notes: [], alerts: [], charted: [] }
  return { ...withLive(b), history: sim(b).history, notes: all('SELECT * FROM icu_notes WHERE patient_id=? ORDER BY id DESC LIMIT 50', b.patient_id), alerts: all('SELECT * FROM icu_alerts WHERE patient_id=? ORDER BY id DESC LIMIT 30', b.patient_id), charted: all('SELECT * FROM icu_vitals WHERE patient_id=? ORDER BY id DESC LIMIT 12', b.patient_id) }
}
/** What the patient's own login may see: their bed only, without staff notes or alarm limits. */
export function ownBed(patientId: number) {
  const b = get(`${BED_SQL} WHERE i.patient_id=?`, patientId); if (!b) return null
  const x: Row = withLive(b)
  return { bed: x.bed, patient: x.patient, doctor: x.doctor, admitted_at: x.admitted_at, camera_paused: x.camera_paused, vitals: x.vitals, level: x.level, support: x.support, history: sim(b).history }
}
const need = (bed: number) => { const b = get('SELECT * FROM icu_beds WHERE bed=?', bed); if (!b?.patient_id) fail('This bed is empty.', 404); return b! }
export function admit(bed: number, x: Row, me: Me) {
  const p = get('SELECT * FROM patients WHERE id=?', Number(x.patientId)) ?? fail('Choose a patient.')
  const d = get(`SELECT * FROM users WHERE id=? AND role='doctor'`, Number(x.doctorId)) ?? fail('Choose the doctor in charge.')
  const dx = String(x.diagnosis ?? '').trim(); if (dx.length < 3) fail('Enter the reason for ICU care.')
  tx(() => {
    const b = get('SELECT * FROM icu_beds WHERE bed=?', bed) ?? fail('Bed not found.', 404)
    if (b.patient_id) fail('This bed is already occupied.', 409)
    if (get('SELECT 1 x FROM icu_beds WHERE patient_id=?', p.id)) fail('This patient is already in an ICU bed.', 409)
    run('UPDATE icu_beds SET patient_id=?, doctor_id=?, diagnosis=?, support=?, admitted_at=?, camera_paused=0, limits=? WHERE bed=?', p.id, d.id, dx.slice(0, 200), String(x.support || 'Room air').slice(0, 60), now(), JSON.stringify(DEFAULT_LIMITS), bed)
    audit(me, 'Admitted to ICU', `${p.name} (${p.uhid}) to bed ${bed}`)
  })
  notifyPatient(p.id, 'info', `Admitted to ICU bed ${bed}`, 'You or your family can see the bedside camera and readings in this app.')
  publish('icu', { patientId: p.id }); publish('tracking', { patientId: p.id })
}
export function discharge(bed: number, me: Me) {
  const b = need(bed)
  tx(() => { run('UPDATE icu_beds SET patient_id=NULL, doctor_id=NULL, diagnosis=NULL, support=NULL, admitted_at=NULL, camera_paused=0 WHERE bed=?', bed); run('UPDATE icu_alerts SET cleared_at=? WHERE bed=? AND cleared_at IS NULL', now(), bed); audit(me, 'Discharged from ICU', `Bed ${bed}, patient #${b.patient_id}`) })
  sims.delete(bed); notifyPatient(b.patient_id, 'success', 'Discharged from the ICU', 'The care team has moved you out of intensive care.')
  publish('icu', { patientId: b.patient_id })
}
export function note(bed: number, text: string, me: Me) { const b = need(bed), t = text.trim(); if (t.length < 2) fail('Write the note first.'); run('INSERT INTO icu_notes(patient_id,author,role,text,at) VALUES(?,?,?,?,?)', b.patient_id, me.name, me.role, t.slice(0, 1000), now()); publish('icu', { staffOnly: true }) }
export function camera(bed: number, paused: boolean, me: Me) { const b = need(bed); run('UPDATE icu_beds SET camera_paused=? WHERE bed=?', paused ? 1 : 0, bed); audit(me, paused ? 'Paused ICU camera' : 'Resumed ICU camera', `Bed ${bed}`); publish('icu', { patientId: b.patient_id }) }
export function setLimits(bed: number, x: Row, me: Me) {
  const b = need(bed), out: Row = {}
  for (const k of Object.keys(DEFAULT_LIMITS)) { const lo = Number(x?.[k]?.[0]), hi = Number(x?.[k]?.[1]); if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo >= hi) fail(`${LABEL[k][0]}: the lower limit must be below the upper limit.`); out[k] = [lo, hi] }
  run('UPDATE icu_beds SET limits=? WHERE bed=?', JSON.stringify(out), bed); audit(me, 'Changed ICU alarm limits', `Bed ${bed}: ${JSON.stringify(out)}`); publish('icu', { patientId: b.patient_id })
}
export function acknowledge(id: number, me: Me) { const r = run('UPDATE icu_alerts SET ack_by=?, ack_at=? WHERE id=? AND ack_by IS NULL', me.name, now(), id); if (!r.changes) fail('This alert was already acknowledged.', 409); audit(me, 'Acknowledged ICU alert', `#${id}`); publish('icu', { staffOnly: true }) }
export function simulate(bed: number, mode: string) { const b = need(bed); if (!['worsening', 'recovering'].includes(mode)) fail('Unknown simulation.'); sim(b).mode = mode as Mode; publish('icu', { staffOnly: true }) }
