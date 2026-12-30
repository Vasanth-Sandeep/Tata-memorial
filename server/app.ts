import express, { type NextFunction, type Request, type RequestHandler, type Response } from 'express'
import { timingSafeEqual } from 'node:crypto'
import { all, audit, dayOf, dayStart, fail, get, now, Problem, run, tx } from './db.ts'
import * as auth from './auth.ts'
import { bearer, can, hash, modulesOf, newPin, only, signedIn, whoIs } from './auth.ts'
import { publish, subscribe } from './live.ts'
import * as T from './tracking.ts'
import * as P from './pharmacy.ts'
import * as I from './icu.ts'
import { DEMO, restart, SHORTCUTS } from './seed.ts'
import { zoneById, zoneByReader } from '../shared/map.ts'
import { MODULES, ROLE_NAMES, roleName, STANDARD, tidy, usesPharmacy, type StaffRole } from '../shared/modules.ts'

export const app = express()
app.disable('x-powered-by')
app.use((_q, res, next) => { res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'same-origin' }); next() })
app.use('/api', express.json({ limit: '100kb' }), (_q, res, next) => { res.set('Cache-Control', 'no-store'); next() })
const api = express.Router()
const ok = (res: Response, x: unknown = { ok: true }) => { res.json(x ?? { ok: true }) }
const id = (q: Request) => { const n = Number(q.params.id); if (!Number.isInteger(n) || n < 1) fail('Not found.', 404); return n }

// ---------- public ----------
api.get('/public', (_q, r) => ok(r, { demo: DEMO, shortcuts: DEMO ? SHORTCUTS : [], services: all('SELECT * FROM services ORDER BY rowid'), doctors: all(`SELECT id,name,specialty,room FROM users WHERE role='doctor' AND active=1 ORDER BY id`), stores: P.stores() }))
api.get('/slots', (q, r) => ok(r, T.slots(String(q.query.service), String(q.query.date), q.query.doctor ? Number(q.query.doctor) : null)))
api.post('/login', (q, r) => ok(r, auth.login(q.body?.kind === 'patient' ? 'patient' : 'staff', String(q.body?.name ?? '').trim(), String(q.body?.secret ?? ''))))
api.post('/demo-login', (q, r) => { const s = SHORTCUTS.find(x => x.id === q.body?.id); if (!DEMO || !s) fail('This demo login is not available.', 404); ok(r, auth.demoSession(s!.id)) })
const registrations = new Map<string, { n: number; until: number }>()
api.post('/register', (q, r) => {
  const me = whoIs(bearer(q))
  if (me && !me.modules?.includes('register')) fail('Your login cannot register patients.', 403)
  if (!me) { const k = q.ip ?? '', a = registrations.get(k), live = a && a.until > Date.now() ? a : { n: 0, until: Date.now() + 3600_000 }; if (live.n >= 20) fail('Too many registrations from this device. Please ask at reception.', 429); live.n++; registrations.set(k, live) }
  const b = q.body ?? {}, s = (k: string, max = 120) => String(b[k] ?? '').trim().slice(0, max)
  const name = s('name'), dob = s('dob'), phone = s('phone').replace(/[\s-]/g, '').replace(/^\+91/, ''), sex = s('sex')
  if (name.length < 3) fail('Enter the full name.')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || Number.isNaN(Date.parse(dob)) || dob > dayOf() || dob < '1900-01-01') fail('Enter a valid date of birth.')
  if (!['Female', 'Male', 'Other'].includes(sex)) fail('Choose the sex recorded on the ID.')
  if (!/^[6-9]\d{9}$/.test(phone)) fail('Enter a 10-digit mobile number.')
  if (b.consent !== true) fail('Consent is needed to store medical details.')
  if (get('SELECT 1 x FROM patients WHERE lower(name)=lower(?) AND dob=? AND phone=?', name, dob, phone)) fail(me ? 'This patient is already registered. Search by name or mobile number.' : 'These details are already registered. Please sign in, or ask at reception.', 409)
  const pin = newPin()
  const p = tx(() => {
    const uhid = `NSE-${10001 + Number(get('SELECT COALESCE(MAX(id),0) n FROM patients')!.n)}`
    const n = run('INSERT INTO patients(uhid,name,dob,sex,phone,blood_group,address,emergency_name,emergency_phone,allergies,pin,source,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)', uhid, name, dob, sex, phone, s('blood_group', 4) || null, s('address', 240) || null, s('emergency_name') || null, s('emergency_phone', 15) || null, s('allergies', 240) || null, hash(pin), me ? 'reception' : 'self', now()).id
    audit(me ?? { name, role: 'patient' }, 'Registered patient', `${name} (${uhid}), consent recorded`)
    return { id: n, uhid, name }
  })
  ok(r, { ...p, pin, session: me ? null : auth.openSession({ id: p.id, name, role: 'patient', uhid: p.uhid }) })
})
// Real RFID gateways post here with the shared key. Without RFID_KEY this door stays shut.
api.post('/gateway/read', (q, r) => {
  const key = process.env.RFID_KEY, got = String(q.headers['x-gateway-key'] ?? '')
  if (!key || key.length !== got.length || !timingSafeEqual(Buffer.from(key), Buffer.from(got))) fail('Gateway not authorised.', 401)
  ok(r, T.readTag(String(q.body?.tag ?? ''), String(q.body?.reader ?? '')))
})

api.use(signedIn)
api.get('/events', (q, r) => subscribe(q, r, () => whoIs(q.sid)))
api.get('/me', (q, r) => ok(r, q.me))
api.post('/logout', (q, r) => { auth.endSession(q.sid); ok(r) })
const SEEN = `role=? AND (module IS NULL OR module IN (SELECT value FROM json_each(?)))`, mods = (q: Request) => JSON.stringify(q.me.modules ?? [])
api.get('/notices', (q, r) => ok(r, q.me.role === 'patient' ? all('SELECT * FROM notices WHERE patient_id=? ORDER BY id DESC LIMIT 40', q.me.id) : all(`SELECT * FROM notices WHERE ${SEEN} ORDER BY id DESC LIMIT 40`, q.me.role, mods(q))))
api.post('/notices/read', (q, r) => { if (q.me.role === 'patient') run('UPDATE notices SET read_at=? WHERE patient_id=? AND read_at IS NULL', now(), q.me.id); else run(`UPDATE notices SET read_at=? WHERE ${SEEN} AND read_at IS NULL`, now(), q.me.role, mods(q)); ok(r) })

// ---------- the patient's own login ----------
const patient = only('patient')
api.get('/my/home', patient, (q, r) => {
  const p = get('SELECT id,uhid,name,dob,sex,phone,blood_group,allergies,current_zone,zone_since FROM patients WHERE id=?', q.me.id)!
  const bookings = all(`${T.BOOKING_SQL} WHERE b.patient_id=? AND b.date>=? AND b.status<>'cancelled' ORDER BY b.date,b.time`, q.me.id, dayOf()).map(b => ({ ...b, ...T.waitFor(b) }))
  const last = get('SELECT * FROM movements WHERE patient_id=? ORDER BY id DESC LIMIT 1', q.me.id)
  ok(r, { patient: p, tag: get('SELECT code,assigned_at FROM tags WHERE patient_id=? AND released_at IS NULL', q.me.id) ?? null, bookings, next: T.pendingToday(q.me.id)[0] ?? null, last: last ?? null, today: dayOf(),
    icu: !!get('SELECT 1 x FROM icu_beds WHERE patient_id=?', q.me.id), rx: P.prescriptions(q.me.id).filter(x => x.status !== 'collected').map(x => ({ id: x.id, status: x.status, total: x.total, doctor: x.doctor, order: x.order })) })
})
api.get('/my/visits', patient, (q, r) => ok(r, { bookings: all(`${T.BOOKING_SQL} WHERE b.patient_id=? ORDER BY b.date DESC,b.time DESC LIMIT 100`, q.me.id), movements: all(`${T.MOVE_SQL} WHERE m.patient_id=? ORDER BY m.id DESC LIMIT 60`, q.me.id) }))
api.post('/my/bookings', patient, (q, r) => ok(r, { id: T.book(q.me.id, q.body ?? {}, q.me) }))
api.post('/my/bookings/:id/cancel', patient, (q, r) => { T.cancelBooking(id(q), q.me, q.me.id); ok(r) })
api.get('/my/prescriptions', patient, (q, r) => ok(r, P.prescriptions(q.me.id)))
api.post('/my/prescriptions/:id/pay', patient, (q, r) => ok(r, P.pay(id(q), String(q.body?.storeId), String(q.body?.method), q.me)))
api.get('/my/icu', patient, (q, r) => ok(r, { bed: I.ownBed(q.me.id) }))

// ---------- patients and bookings, for staff ----------
// Two checks: the module must be part of the login, and some actions also need the right profession.
const both = (a: RequestHandler, b: RequestHandler): RequestHandler => (q, r, next) => a(q, r, () => b(q, r, next))
const desk = can('register'), ward = can('icu'), carers = both(ward, only('doctor', 'nurse')), icuDoctor = both(ward, only('doctor'))
api.get('/patients', can('patients', 'register', 'icu'), (q, r) => {
  const s = `%${String(q.query.q ?? '').trim()}%`
  ok(r, all(`SELECT p.id,p.uhid,p.name,p.dob,p.sex,p.phone,p.blood_group,p.allergies,p.source,p.created_at,p.current_zone,p.zone_since,t.code tag,
    (SELECT COUNT(*) FROM bookings b WHERE b.patient_id=p.id AND b.date=? AND b.status<>'cancelled') today, (SELECT bed FROM icu_beds i WHERE i.patient_id=p.id) bed
    FROM patients p LEFT JOIN tags t ON t.patient_id=p.id AND t.released_at IS NULL WHERE p.name LIKE ? OR p.uhid LIKE ? OR p.phone LIKE ? OR t.code LIKE ? ORDER BY p.id DESC LIMIT 100`, dayOf(), s, s, s, s))
})
api.get('/patients/:id', can('patients', 'register', 'today'), (q, r) => {
  const p = get('SELECT p.*, t.code tag, t.assigned_at tag_at FROM patients p LEFT JOIN tags t ON t.patient_id=p.id AND t.released_at IS NULL WHERE p.id=?', id(q)) ?? fail('Patient not found.', 404)
  delete p.pin
  const med = q.me.role === 'staff' ? ['today', 'icu', 'orders', 'summary'].some(m => q.me.modules?.includes(m)) : q.me.role !== 'reception'
  if (med) audit(q.me, 'Opened patient record', `${p.name} (${p.uhid})`)
  ok(r, { ...p, bookings: all(`${T.BOOKING_SQL} WHERE b.patient_id=? ORDER BY b.date DESC,b.time DESC LIMIT 50`, p.id), movements: all(`${T.MOVE_SQL} WHERE m.patient_id=? ORDER BY m.id DESC LIMIT 50`, p.id), prescriptions: med ? P.prescriptions(p.id) : null, bed: get('SELECT bed FROM icu_beds WHERE patient_id=?', p.id)?.bed ?? null })
})
api.post('/patients/:id/bookings', (q, r, next) => q.me.role === 'doctor' ? can('patients', 'today')(q, r, next) : can('register')(q, r, next), (q, r) => ok(r, { id: T.book(id(q), q.body ?? {}, q.me) }))
api.post('/patients/:id/tag', desk, (q, r) => { T.assignTag(id(q), String(q.body?.code ?? ''), q.me); ok(r) })
api.post('/patients/:id/tag/release', desk, (q, r) => { T.releaseTag(id(q), q.me); ok(r) })
api.post('/patients/:id/pin', desk, (q, r) => { const pin = newPin(), n = run('UPDATE patients SET pin=? WHERE id=?', hash(pin), id(q)); if (!n.changes) fail('Patient not found.', 404); run('DELETE FROM sessions WHERE patient_id=?', id(q)); audit(q.me, 'Issued new patient PIN', `Patient #${id(q)}`); ok(r, { pin }) })
api.post('/bookings/:id/cancel', desk, (q, r) => { T.cancelBooking(id(q), q.me); ok(r) })
api.get('/queue', can('queue', 'today'), (q, r) => ok(r, T.queue(q.query.zone ? String(q.query.zone) : null, q.me.role === 'doctor' ? q.me.id : null)))
api.post('/queue/:id/:to', only('doctor', 'nurse', 'admin', 'pharmacist', 'staff'), can('queue', 'today'), (q, r) => { const to = String(q.params.to); if (to !== 'called' && to !== 'completed') return fail('Unknown step.'); T.moveQueue(id(q), to, q.me); ok(r) })

// ---------- live tracking ----------
api.get('/tracking/live', can('tracking', 'overview', 'simulator'), (_q, r) => ok(r, { patients: T.liveMap(), activity: T.activityOn() }))
api.get('/tracking/log', can('log'), (q, r) => {
  const day = String(q.query.date || dayOf()); if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) fail('Choose a date.')
  const end = new Date(new Date(`${day}T00:00:00`).getTime() + 86400_000).toISOString()
  ok(r, all(`${T.MOVE_SQL} WHERE m.entered_at>=? AND m.entered_at<? ORDER BY m.entered_at DESC, m.id DESC LIMIT 1000`, dayStart(day), end))
})
api.post('/simulator/read', can('simulator'), (q, r) => ok(r, T.readTag(String(q.body?.tag ?? ''), zoneByReader(String(q.body?.reader))?.reader ?? zoneById(String(q.body?.zone))?.reader ?? '')))
api.post('/simulator/activity', can('simulator'), (q, r) => { if (!DEMO) fail('Only available with sample data.'); T.setActivity(!!q.body?.on); publish('tracking', { staffOnly: true }); ok(r) })

api.post('/simulator/restart', can('simulator'), (_q, r) => { if (!DEMO) fail('Only available with sample data.'); restart(); ok(r) })

// ---------- pharmacy ----------
api.get('/pharmacy/stock', can('stock', 'orders', 'transfers', 'today'), (_q, r) => ok(r, { stores: P.stores(), medicines: P.stock() }))
api.post('/pharmacy/receive', can('stock'), (q, r) => { P.receive(q.body ?? {}, q.me); ok(r) })
api.post('/pharmacy/adjust', can('stock'), (q, r) => { P.adjust(q.body ?? {}, q.me); ok(r) })
api.get('/pharmacy/transfers', can('transfers'), (_q, r) => ok(r, P.transfers()))
api.post('/pharmacy/transfers', can('transfers', 'stock', 'summary'), (q, r) => { P.requestTransfer(q.body ?? {}, q.me); ok(r) })
api.post('/pharmacy/transfers/:id/:step', can('transfers'), (q, r) => { P.stepTransfer(id(q), String(q.params.step), q.me); ok(r) })
api.get('/pharmacy/orders', can('orders'), (q, r) => ok(r, P.orders(q.me)))
api.get('/pharmacy/token/:token', can('orders'), (q, r) => ok(r, P.findToken(String(q.params.token), q.me)))
api.post('/pharmacy/orders/:id/:step', can('orders'), (q, r) => { P.stepOrder(id(q), String(q.params.step), q.body ?? {}, q.me); ok(r) })
api.get('/pharmacy/summary', can('summary'), (_q, r) => ok(r, P.summary()))
api.post('/prescriptions', only('doctor'), can('today'), (q, r) => ok(r, { id: P.prescribe(q.body ?? {}, q.me) }))

// ---------- Tele-ICU ----------
api.get('/icu', ward, (_q, r) => ok(r, I.ward()))
api.get('/icu/:id', ward, (q, r) => ok(r, I.bedDetail(id(q))))
api.post('/icu/:id/view', ward, (q, r) => { audit(q.me, 'Viewed ICU camera', `Bed ${id(q)}`); ok(r) })
api.post('/icu/:id/admit', carers, (q, r) => { I.admit(id(q), q.body ?? {}, q.me); ok(r) })
api.post('/icu/:id/discharge', icuDoctor, (q, r) => { I.discharge(id(q), q.me); ok(r) })
api.post('/icu/:id/note', carers, (q, r) => { I.note(id(q), String(q.body?.text ?? ''), q.me); ok(r) })
api.post('/icu/:id/camera', carers, (q, r) => { I.camera(id(q), !!q.body?.paused, q.me); ok(r) })
api.post('/icu/:id/limits', icuDoctor, (q, r) => { I.setLimits(id(q), q.body ?? {}, q.me); ok(r) })
api.post('/icu/:id/simulate', ward, (q, r) => { if (!DEMO) fail('Only available with sample data.'); I.simulate(id(q), String(q.body?.mode)); ok(r) })
api.post('/icu/alerts/:id/ack', carers, (q, r) => { I.acknowledge(id(q), q.me); ok(r) })

// ---------- administration ----------
const admin = can('users')
/** Checks a chosen list. Returns null for the role's standard set, so later changes to that set apply too. */
function chosen(role: StaffRole, v: unknown) {
  if (!Array.isArray(v) || !v.length) return fail('Choose at least one module.')
  if (v.some(m => !MODULES.some(a => a.id === m))) fail('One of these modules does not exist.')
  const ids = tidy(v); return String(ids) === String(tidy(STANDARD[role])) ? null : JSON.stringify(ids)
}
const pharmacyOf = (v: unknown) => { const s = String(v ?? ''); if (s && !get('SELECT 1 x FROM stores WHERE id=?', s)) fail('Choose the pharmacy they work in.'); return s || null }
api.get('/admin/overview', can('overview'), (_q, r) => {
  const n = (sql: string, ...a: any[]) => Number(get(sql, ...a)!.n), d = dayOf(), s = dayStart()
  ok(r, { registered: n('SELECT COUNT(*) n FROM patients WHERE created_at>=?', s), inside: n('SELECT COUNT(*) n FROM patients p JOIN tags t ON t.patient_id=p.id AND t.released_at IS NULL WHERE current_zone IS NOT NULL'), bookings: n(`SELECT COUNT(*) n FROM bookings WHERE date=? AND status<>'cancelled'`, d), arrived: n(`SELECT COUNT(*) n FROM bookings WHERE date=? AND arrived_at IS NOT NULL`, d),
    wrong: n(`SELECT COUNT(*) n FROM movements WHERE entered_at>=? AND result IN('wrong','safety')`, s), icu: n('SELECT COUNT(*) n FROM icu_beds WHERE patient_id IS NOT NULL'), alerts: n('SELECT COUNT(*) n FROM icu_alerts WHERE cleared_at IS NULL'), sales: n(`SELECT COALESCE(SUM(amount_paise),0) n FROM orders WHERE paid_at>=? AND status<>'cancelled'`, s), waitingOrders: n(`SELECT COUNT(*) n FROM orders WHERE status IN('placed','packing','ready')`),
    recent: all(`${T.MOVE_SQL} ORDER BY m.entered_at DESC, m.id DESC LIMIT 12`), services: all(`SELECT b.zone_id zone, COUNT(*) booked, SUM(arrived_at IS NOT NULL) arrived, SUM(b.status='completed') completed FROM bookings b WHERE date=? AND status<>'cancelled' GROUP BY zone_id`, d) })
})
api.get('/admin/audit', can('audit'), (q, r) => { const s = `%${String(q.query.q ?? '')}%`; ok(r, all('SELECT * FROM audit WHERE actor LIKE ? OR action LIKE ? OR detail LIKE ? ORDER BY id DESC LIMIT 300', s, s, s)) })
api.get('/admin/users', admin, (_q, r) => ok(r, all('SELECT u.id,u.username,u.name,u.role,u.specialty,u.room,u.active,u.modules,u.title,u.store_id,s.name store FROM users u LEFT JOIN stores s ON s.id=u.store_id ORDER BY u.name').map(u => ({ ...u, modules: modulesOf(u as any) }))))
api.post('/admin/users', admin, (q, r) => {
  const b = q.body ?? {}, username = String(b.username ?? '').trim().toLowerCase(), name = String(b.name ?? '').trim(), role = String(b.role ?? ''), pw = String(b.password ?? '')
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) fail('The username needs 3 to 30 letters or numbers, without spaces.')
  if (name.length < 3) fail('Enter the full name.')
  const own = role === 'staff', title = own ? String(b.title ?? '').trim().replace(/\s+/g, ' ') : null
  if (!Object.hasOwn(ROLE_NAMES, role)) fail('Choose a role.')
  if (own && (title!.length < 2 || title!.length > 40)) fail('The role name needs 2 to 40 letters.')
  if (own && Object.values(ROLE_NAMES).some(n => n.toLowerCase() === title!.toLowerCase())) fail('That role already exists. Choose it from the list.')
  if (pw.length < 8) fail('The password needs at least 8 characters.')
  if (get('SELECT 1 x FROM users WHERE username=?', username)) fail('That username is taken.', 409)
  const modules = chosen(role as StaffRole, b.modules ?? STANDARD[role as StaffRole]), st = usesPharmacy(b.modules ?? STANDARD[role as StaffRole]) ? pharmacyOf(b.storeId) : null
  // Reuse the spelling of an existing role, so "lab technician" joins "Lab technician".
  const known = own ? get('SELECT title FROM users WHERE lower(title)=lower(?)', title)?.title ?? title : null
  const n = run('INSERT INTO users(username,name,role,password,specialty,room,store_id,modules,title) VALUES(?,?,?,?,?,?,?,?,?)', username, name, role, hash(pw), role === 'doctor' ? String(b.specialty ?? '') || 'General' : null, role === 'doctor' ? String(b.room ?? '') || null : null, st, modules, known)
  audit(q.me, 'Added staff login', `${name}, ${known ?? role}`); ok(r, { id: n.id })
})
api.post('/admin/users/:id/modules', admin, (q, r) => {
  const u = get('SELECT * FROM users WHERE id=?', id(q)) ?? fail('User not found.', 404), everyone = q.body?.everyone === true, value = chosen(u.role, q.body?.modules), ids: string[] = q.body.modules
  const group = (x: { role: string; title?: string | null }) => `${x.role}:${x.title ?? ''}`
  if ((u.id === q.me.id || (everyone && group(u as any) === group(q.me))) && !ids.includes('users')) fail('You cannot remove Users and modules from your own login.')
  const st = q.body.storeId === undefined ? undefined : pharmacyOf(q.body.storeId)
  const n = tx(() => {
    if (st !== undefined) run('UPDATE users SET store_id=? WHERE id=?', st, u.id)
    return everyone ? run("UPDATE users SET modules=? WHERE role=? AND COALESCE(title,'')=COALESCE(?,'')", value, u.role, u.title).changes : run('UPDATE users SET modules=? WHERE id=?', value, u.id).changes
  })
  audit(q.me, 'Changed modules', `${everyone ? `Every ${roleName(u as any).toLowerCase()}` : u.name}: ${MODULES.filter(m => ids.includes(m.id)).map(m => m.name).join(', ')}`)
  publish('access', { staffOnly: true }); ok(r, { changed: n })
})
api.post('/admin/users/:id/active', admin, (q, r) => { if (id(q) === q.me.id) fail('You cannot turn off your own login.'); run('UPDATE users SET active=? WHERE id=?', q.body?.active ? 1 : 0, id(q)); run('DELETE FROM sessions WHERE user_id=?', id(q)); audit(q.me, q.body?.active ? 'Enabled login' : 'Disabled login', `User #${id(q)}`); ok(r) })

api.use((_q, _r) => fail('Not found.', 404))
app.use('/api', api)
app.use('/api', (e: any, _q: Request, res: Response, _n: NextFunction) => {
  if (e instanceof Problem) return void res.status(e.status).json({ error: e.message })
  if (e?.type === 'entity.parse.failed') return void res.status(400).json({ error: 'The request could not be read.' })
  console.error(e); res.status(500).json({ error: 'Something went wrong on the server. Please try again.' })
})
