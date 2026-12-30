import { ZONES, zoneById, zoneByReader } from '../shared/map.ts'
import { addDays, all, audit, dayOf, dayStart, fail, get, ms, now, run, tx, type Row } from './db.ts'
import { notifyPatient, notifyRole, publish } from './live.ts'

export const readerOf = (zone: string) => zoneById(zone)?.reader ?? ''
export interface Actor { name: string; role: string }
const PREFIX: Record<string, string> = { OPD: 'OPD', LAB: 'LAB', RADIOLOGY: 'RAD', DAYCARE: 'DAY', IPD: 'IPD', RADIATION: 'RTX', PROCEDURE: 'PRO', BLOOD: 'BLD' }
export const BOOKING_SQL = `SELECT b.*, s.name service, s.kind, s.minutes, s.prep, s.price, u.name doctor, u.room, u.specialty, p.name patient, p.uhid, p.dob, p.sex, p.allergies, p.current_zone,
  (SELECT code FROM tags t WHERE t.patient_id=p.id AND t.released_at IS NULL) tag
  FROM bookings b JOIN services s ON s.id=b.service_id JOIN patients p ON p.id=b.patient_id LEFT JOIN users u ON u.id=b.doctor_id`

// ---------- wristbands ----------
export function assignTag(patientId: number, code: string, by: Actor) {
  if (!/^\d{6}$/.test(code)) fail('The wristband ID must be exactly 6 digits.')
  const p = get('SELECT * FROM patients WHERE id=?', patientId) ?? fail('Patient not found.', 404)
  tx(() => {
    const used = get('SELECT t.*, p.name FROM tags t JOIN patients p ON p.id=t.patient_id WHERE code=? AND released_at IS NULL', code)
    if (used && used.patient_id === patientId) fail('This patient is already wearing that wristband.')
    if (used) fail(`Wristband ${code} is already worn by ${used.name}. Check the number, or release it first.`, 409)
    run('UPDATE tags SET released_at=? WHERE patient_id=? AND released_at IS NULL', now(), patientId)
    run('INSERT INTO tags(code,patient_id,assigned_by,assigned_at) VALUES(?,?,?,?)', code, patientId, by.name, now())
    audit(by, 'Assigned wristband', `${code} to ${p.name} (${p.uhid})`)
  })
  publish('tracking', { patientId }); notifyPatient(patientId, 'success', 'Wristband linked', `Your wristband ${code} is active. Follow the map in this app to your appointment.`)
}
export function releaseTag(patientId: number, by: Actor) {
  tx(() => {
    const t = get('SELECT * FROM tags WHERE patient_id=? AND released_at IS NULL', patientId) ?? fail('This patient has no active wristband.')
    run('UPDATE tags SET released_at=? WHERE id=?', now(), t.id)
    run('UPDATE movements SET left_at=? WHERE patient_id=? AND left_at IS NULL', now(), patientId)
    run('UPDATE patients SET current_zone=NULL, zone_since=NULL WHERE id=?', patientId)
    audit(by, 'Released wristband', `${t.code}`)
  })
  publish('tracking', { patientId })
}

// ---------- RFID reads ----------
export const pendingToday = (patientId: number) => all(`${BOOKING_SQL} WHERE b.patient_id=? AND b.date=? AND b.status IN('booked','arrived','called') ORDER BY b.time`, patientId, dayOf())

function punctuality(date: string, time: string) {
  const diff = Math.round((ms() - new Date(`${date}T${time}:00`).getTime()) / 60000)
  const span = (m: number) => m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`
  return diff > 5 ? `${span(diff)} late` : diff < -5 ? `${span(-diff)} early` : 'On time'
}

/** One tag seen by one gateway. A real gateway and the simulator both end up here. */
export function readTag(code: string, reader: string) {
  const zone = zoneByReader(reader) ?? fail('Unknown gateway.', 404)
  const tag = get('SELECT t.*, p.name, p.uhid, p.current_zone FROM tags t JOIN patients p ON p.id=t.patient_id WHERE t.code=? AND t.released_at IS NULL', code)
  if (!tag) { audit({ name: reader, role: 'gateway' }, 'Unknown wristband', `${code} seen at ${zone.name}`); return fail(`Wristband ${code} is not linked to any patient.`, 404) }
  const pid: number = tag.patient_id
  if (tag.current_zone === zone.id) return { result: 'duplicate', patient: tag.name, zone: zone.name, note: 'Already recorded here' }

  let result = 'passing', note = '', expected: string | null = null, bookingId: number | null = null
  const later: (() => void)[] = []
  tx(() => {
    const at = now()
    const bed = get('SELECT bed FROM icu_beds WHERE patient_id=?', pid)
    const pending = pendingToday(pid)
    const here = pending.find(b => b.zone_id === zone.id)
    const next = pending[0]
    if (bed) {
      expected = 'ICU'
      if (zone.id === 'ICU') { result = 'correct'; note = `ICU bed ${bed.bed}` }
      else {
        result = 'safety'; note = `ICU patient outside the safety zone (bed ${bed.bed})`
        later.push(() => ['nurse', 'admin', 'staff'].forEach(r => notifyRole(r, 'icu', 'danger', 'ICU safety zone alert', `${tag.name} (bed ${bed.bed}) was detected at ${zone.name}.`)),
          () => notifyPatient(pid, 'danger', 'Please stay where you are', `You are outside the ICU, at ${zone.name}. A nurse has been told and will come to you.`))
      }
    } else if (here) {
      result = 'correct'; bookingId = here.id; expected = zone.id
      if (here.status === 'booked') {
        note = punctuality(here.date, here.time)
        const n = Number(get(`SELECT COUNT(*) c FROM bookings WHERE date=? AND zone_id=? AND token IS NOT NULL`, here.date, zone.id)!.c) + 1
        const token = `${PREFIX[zone.id] ?? zone.id.slice(0, 3)}-${String(n).padStart(3, '0')}`
        run(`UPDATE bookings SET status='arrived', arrived_at=?, token=? WHERE id=?`, at, token, here.id)
        later.push(() => notifyPatient(pid, 'success', `You have arrived at ${zone.short}`, `Your arrival is recorded. Your queue token is ${token}.`), () => publish('bookings', { patientId: pid }))
      } else note = 'Came back to the department'
    } else if (zone.kind === 'care' || zone.kind === 'restricted') {
      const doneHere = get(`SELECT 1 x FROM bookings WHERE patient_id=? AND date=? AND zone_id=? AND status='completed'`, pid, dayOf(), zone.id)
      if (doneHere && zone.kind === 'care') note = 'Visit here already completed'
      else {
        result = 'wrong'; expected = next?.zone_id ?? null; bookingId = next?.id ?? null
        const should = zoneById(expected)
        note = should ? `Expected at ${should.short}` : 'No booking today'
        later.push(() => notifyPatient(pid, 'danger', 'You are entering the wrong area', should
          ? `You are at ${zone.name}. Your ${next.service.toLowerCase()} is at ${should.name}. Open the map for the way there.`
          : `You are at ${zone.name}, and you have no booking here today. Please ask at the help desk.`),
          () => notifyRole('reception', 'tracking', 'warning', 'Patient in the wrong area', `${tag.name} (${tag.uhid}) entered ${zone.short}. ${note}.`),
          () => notifyRole('admin', 'tracking', 'warning', 'Patient in the wrong area', `${tag.name} (${tag.uhid}) entered ${zone.short}. ${note}.`),
          () => notifyRole('staff', 'tracking', 'warning', 'Patient in the wrong area', `${tag.name} (${tag.uhid}) entered ${zone.short}. ${note}.`))
      }
    }
    run('UPDATE movements SET left_at=? WHERE patient_id=? AND left_at IS NULL', at, pid)
    run('INSERT INTO movements(patient_id,tag_code,zone_id,reader,entered_at,result,booking_id,expected_zone,note) VALUES(?,?,?,?,?,?,?,?,?)', pid, code, zone.id, reader, at, result, bookingId, expected, note)
    run('UPDATE patients SET current_zone=?, zone_since=? WHERE id=?', zone.id, at, pid)
  })
  later.forEach(f => f())
  publish('tracking', { patientId: pid })
  return { result, patient: tag.name, zone: zone.name, note, expected: zoneById(expected)?.name ?? null }
}

export const MOVE_SQL = `SELECT m.*, p.name patient, p.uhid, b.time booked_time, s.name service FROM movements m JOIN patients p ON p.id=m.patient_id LEFT JOIN bookings b ON b.id=m.booking_id LEFT JOIN services s ON s.id=b.service_id`

export function liveMap() {
  const patients = all(`SELECT p.id, p.name, p.uhid, p.current_zone zone, p.zone_since since, t.code tag,
    (SELECT result FROM movements m WHERE m.patient_id=p.id ORDER BY id DESC LIMIT 1) result,
    (SELECT note FROM movements m WHERE m.patient_id=p.id ORDER BY id DESC LIMIT 1) note
    FROM patients p JOIN tags t ON t.patient_id=p.id AND t.released_at IS NULL ORDER BY p.name`)
  for (const p of patients) p.next = get(`SELECT b.zone_id zone, b.time, s.name service FROM bookings b JOIN services s ON s.id=b.service_id WHERE b.patient_id=? AND b.date=? AND b.status IN('booked','arrived','called') ORDER BY b.time LIMIT 1`, p.id, dayOf()) ?? null
  return patients
}

// ---------- bookings ----------
const OPEN = 8 * 60, CLOSE = 20 * 60, TEST_CAPACITY = 4
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
export function slots(serviceId: string, date: string, doctorId: number | null) {
  const s = get('SELECT * FROM services WHERE id=?', serviceId) ?? fail('Choose a service.')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < dayOf() || date > addDays(90)) fail('Choose a date within the next 90 days.')
  const step = s.kind === 'consult' ? 15 : 30
  const taken = all(`SELECT time, COUNT(*) n FROM bookings WHERE date=? AND status<>'cancelled' AND ${doctorId ? 'doctor_id=?' : 'service_id=?'} GROUP BY time`, date, doctorId ?? serviceId)
  const cap = doctorId ? 1 : TEST_CAPACITY
  const d = new Date(ms()), minNow = date === dayOf() ? d.getHours() * 60 + d.getMinutes() : -1
  const out: { time: string; free: boolean }[] = []
  for (let m = OPEN; m < CLOSE; m += step) if (m > minNow) { const time = hhmm(m); out.push({ time, free: (taken.find(t => t.time === time)?.n ?? 0) < cap }) }
  return out
}
export function book(patientId: number, b: Row, by: Actor) {
  const s = get('SELECT * FROM services WHERE id=?', String(b.serviceId ?? '')) ?? fail('Choose a service.')
  const doctorId = s.kind === 'consult' ? Number(b.doctorId) : null
  if (doctorId !== null && !get(`SELECT 1 x FROM users WHERE id=? AND role='doctor' AND active=1`, doctorId)) fail('Choose a doctor.')
  const date = String(b.date ?? ''), time = String(b.time ?? '')
  const id = tx(() => {
    const slot = slots(s.id, date, doctorId).find(x => x.time === time) ?? fail('Choose a time from the list.')
    if (!slot.free) fail('That time was just taken. Please choose another.', 409)
    if (get(`SELECT 1 x FROM bookings WHERE patient_id=? AND date=? AND time=? AND status<>'cancelled'`, patientId, date, time)) fail('This patient already has a booking at that time.', 409)
    const r = run('INSERT INTO bookings(patient_id,service_id,doctor_id,zone_id,date,time,priority,reason,created_at) VALUES(?,?,?,?,?,?,?,?,?)', patientId, s.id, doctorId, s.zone_id, date, time, by.role !== 'patient' && b.priority ? 1 : 0, String(b.reason ?? '').slice(0, 300) || null, now())
    audit(by, 'Booked', `${s.name} on ${date} at ${time} for patient #${patientId}`)
    return r.id
  })
  publish('bookings', { patientId }); return id
}
export function cancelBooking(id: number, by: Actor, patientId?: number) {
  const b = get('SELECT * FROM bookings WHERE id=?', id)
  if (!b || (patientId && b.patient_id !== patientId)) return fail('Booking not found.', 404)
  if (b.status !== 'booked') fail('Only a booking that has not started can be cancelled.')
  run(`UPDATE bookings SET status='cancelled' WHERE id=?`, id); audit(by, 'Cancelled booking', `#${id}`); publish('bookings', { patientId: b.patient_id })
}
export function queue(zone: string | null, doctorId: number | null) {
  const rows = all(`${BOOKING_SQL} WHERE b.date=? AND b.status<>'cancelled' ${zone ? 'AND b.zone_id=?' : ''} ${doctorId ? 'AND b.doctor_id=?' : ''} ORDER BY CASE b.status WHEN 'called' THEN 0 WHEN 'arrived' THEN 1 WHEN 'booked' THEN 2 ELSE 3 END, b.priority DESC, COALESCE(b.arrived_at,b.time)`, ...[dayOf(), zone, doctorId].filter(x => x !== null) as any[])
  return rows.map(b => ({ ...b, ...waitFor(b) }))
}
export function waitFor(b: Row) {
  if (b.status !== 'arrived') return { ahead: 0, wait: 0 }
  const same = b.doctor_id ? ['doctor_id', b.doctor_id] : ['service_id', b.service_id]
  const ahead = Number(get(`SELECT COUNT(*) c FROM bookings WHERE date=? AND ${same[0]}=? AND id<>? AND (status='called' OR (status='arrived' AND (priority>? OR (priority=? AND arrived_at<?))))`, b.date, same[1], b.id, b.priority, b.priority, b.arrived_at)!.c)
  return { ahead, wait: ahead * b.minutes }
}
export function moveQueue(id: number, to: 'called' | 'completed', by: Actor & { id: number }) {
  const b = get(`${BOOKING_SQL} WHERE b.id=?`, id) ?? fail('Booking not found.', 404)
  if (by.role === 'doctor' && b.doctor_id && b.doctor_id !== by.id) fail('This patient is booked with another doctor.', 403)
  const need = to === 'called' ? 'arrived' : 'called'
  if (b.status !== need) fail(to === 'called' ? 'Only a patient who has arrived can be called.' : 'Call the patient before completing the visit.')
  run(`UPDATE bookings SET status=?, ${to}_at=? WHERE id=?`, to, now(), id)
  audit(by, to === 'called' ? 'Called patient' : 'Completed visit', `${b.token} ${b.patient}`)
  if (to === 'called') notifyPatient(b.patient_id, 'success', 'It is your turn', `Token ${b.token}: please go in${b.room ? ` to ${b.room}` : ''} now.`)
  else {
    const next = pendingToday(b.patient_id)[0]
    notifyPatient(b.patient_id, 'info', `${b.service} completed`, next ? `Next: ${next.service} at ${next.time}, ${zoneById(next.zone_id)?.name}.` : 'You have no more bookings today.')
  }
  publish('bookings', { patientId: b.patient_id }); publish('tracking', { patientId: b.patient_id })
}

// ---------- optional background activity, for demonstrations ----------
let timer: NodeJS.Timeout | null = null
export const activityOn = () => !!timer
export function setActivity(on: boolean) {
  if (timer) { clearInterval(timer); timer = null }
  if (!on) return
  timer = setInterval(() => {
    const people = all(`SELECT p.id, t.code FROM patients p JOIN tags t ON t.patient_id=p.id AND t.released_at IS NULL WHERE p.source='demo' AND p.id NOT IN(SELECT patient_id FROM icu_beds WHERE patient_id IS NOT NULL)`)
    const p = people[Math.floor(Math.random() * people.length)]; if (!p) return
    const next = pendingToday(p.id).find(b => b.status === 'booked')
    const roam = ZONES.filter(z => Math.random() < 0.12 ? z.kind === 'care' : z.kind === 'open')
    const zone = next && Math.random() < 0.55 ? zoneById(next.zone_id)! : roam[Math.floor(Math.random() * roam.length)]
    if (zone) try { readTag(p.code, zone.reader) } catch { /* wristband released in the meantime */ }
  }, 5000)
}
export { dayStart }
