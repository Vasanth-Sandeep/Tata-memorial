import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
process.env.DB_FILE = ':memory:'
const { app } = await import('../server/app.ts')
const { seed, restart, DEMO_PASSWORD, DEMO_PIN, SHORTCUTS } = await import('../server/seed.ts')
const { addDays, get, all } = await import('../server/db.ts')
const { tick } = await import('../server/icu.ts')
let srv: Server, base = ''
before(async () => { seed(); srv = app.listen(0); await new Promise(r => srv.once('listening', r)); base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/api` })
after(() => { srv.close(); srv.closeAllConnections() })
const call = async (tok: string | null, method: string, url: string, body?: unknown) => { const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: `Bearer ${tok}` } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { s: r.status, b: await r.json() as any } }
const as = async (who: string) => (await call(null, 'POST', '/login', who.startsWith('NSE-') ? { kind: 'patient', name: who, secret: DEMO_PIN } : { kind: 'staff', name: who, secret: DEMO_PASSWORD })).b.token as string
const person = { name: 'Test Person', dob: '1990-01-01', sex: 'Other', phone: '9876543210', consent: true }

test('registration, booking, wristband, wrong area, correct arrival, queue', async () => {
  const rec = await as('reception'), admin = await as('admin')
  assert.equal((await call(rec, 'POST', '/register', { ...person, consent: false })).s, 400)
  const reg = (await call(rec, 'POST', '/register', person)).b
  assert.match(reg.pin, /^\d{6}$/)
  assert.equal((await call(rec, 'POST', '/register', person)).s, 409)
  const doctor = (await call(null, 'GET', '/public')).b.doctors.find((d: any) => d.name.includes('Joshi'))
  const slot = (await call(null, 'GET', `/slots?service=OPD&doctor=${doctor.id}&date=${addDays(1)}`)).b.find((x: any) => x.free)
  const bk = { serviceId: 'OPD', doctorId: doctor.id, date: addDays(1), time: slot.time }
  const { id } = (await call(rec, 'POST', `/patients/${reg.id}/bookings`, bk)).b
  assert.equal((await call(rec, 'POST', `/patients/1/bookings`, bk)).s, 409, 'slot cannot be double-booked')
  const { run, dayOf } = await import('../server/db.ts'); run('UPDATE bookings SET date=?, time=? WHERE id=?', dayOf(), '23:57', id) // off the slot grid, so it never meets a sample booking
  assert.equal((await call(rec, 'POST', `/patients/${reg.id}/tag`, { code: '12345' })).s, 400)
  assert.equal((await call(rec, 'POST', `/patients/${reg.id}/tag`, { code: '482915' })).s, 409, 'band worn by someone else')
  assert.equal((await call(rec, 'POST', `/patients/${reg.id}/tag`, { code: '555111' })).s, 200)
  const wrong = (await call(admin, 'POST', '/simulator/read', { tag: '555111', zone: 'IPD' })).b
  assert.equal(wrong.result, 'wrong'); assert.match(wrong.expected, /OPD/)
  const pt = (await call(null, 'POST', '/login', { kind: 'patient', name: reg.uhid, secret: reg.pin })).b.token
  let home = (await call(pt, 'GET', '/my/home')).b
  assert.equal(home.last.result, 'wrong'); assert.equal(home.next.zone_id, 'OPD')
  const right = (await call(admin, 'POST', '/simulator/read', { tag: '555111', zone: 'OPD' })).b
  assert.equal(right.result, 'correct')
  assert.equal((await call(admin, 'POST', '/simulator/read', { tag: '555111', zone: 'OPD' })).b.result, 'duplicate')
  home = (await call(pt, 'GET', '/my/home')).b
  assert.equal(home.next.status, 'arrived'); assert.match(home.next.token, /^OPD-\d{3}$/)
  const log = (await call(admin, 'GET', '/tracking/log')).b.filter((m: any) => m.patient_id === reg.id)
  assert.equal(log.length, 2); assert.ok(log[1].left_at && !log[0].left_at)
  const doc = await as('doctor')
  assert.equal((await call(doc, 'POST', `/queue/${id}/completed`)).s, 400, 'must be called first')
  assert.equal((await call(doc, 'POST', `/queue/${id}/called`)).s, 200)
  assert.equal((await call(doc, 'POST', `/queue/${id}/completed`)).s, 200)
})

test('prescription, payment, token, pickup; stock is reserved then deducted by nearest expiry', async () => {
  const pt = await as('NSE-10001'), ph = await as('pharmacist'), other = await as('pharmacist1')
  const rx = (await call(pt, 'GET', '/my/prescriptions')).b[0]
  const sum = () => get(`SELECT SUM(qty) q, SUM(reserved) r FROM batches WHERE medicine_id=1 AND store_id='PC'`)!
  const a = sum()
  assert.equal((await call(await as('NSE-10002'), 'POST', `/my/prescriptions/${rx.id}/pay`, { storeId: 'PC', method: 'UPI' })).s, 404, 'other patients cannot pay or see it')
  const twice = await Promise.all([1, 2].map(() => call(pt, 'POST', `/my/prescriptions/${rx.id}/pay`, { storeId: 'PC', method: 'UPI' })))
  assert.deepEqual(twice.map(x => x.s).sort(), [200, 409], 'double click pays once')
  const o = twice.find(x => x.s === 200)!.b
  assert.match(o.token, /^C-\d{4}$/); assert.equal(sum().r, a.r + 10); assert.equal(sum().q, a.q)
  assert.equal((await call(other, 'GET', `/pharmacy/token/${o.token}`)).s, 404)
  assert.equal((await call(ph, 'GET', `/pharmacy/token/${o.token.slice(2)}`)).b.id, o.id)
  assert.equal((await call(other, 'POST', `/pharmacy/orders/${o.id}/pack`)).s, 403)
  assert.equal((await call(ph, 'POST', `/pharmacy/orders/${o.id}/handover`, { token: o.token })).s, 409)
  await call(ph, 'POST', `/pharmacy/orders/${o.id}/pack`); await call(ph, 'POST', `/pharmacy/orders/${o.id}/ready`)
  assert.equal((await call(ph, 'POST', `/pharmacy/orders/${o.id}/handover`, { token: '0000' })).s, 400)
  assert.equal((await call(ph, 'POST', `/pharmacy/orders/${o.id}/handover`, { token: o.token })).s, 200)
  assert.equal(sum().q, a.q - 10); assert.equal(sum().r, a.r)
  const first = get(`SELECT expiry FROM batches WHERE medicine_id=1 AND store_id='PC' ORDER BY expiry LIMIT 1`)!, used = get(`SELECT b.expiry FROM allocations a JOIN batches b ON b.id=a.batch_id WHERE a.order_id=? AND a.medicine_id=1`, o.id)!
  assert.equal(used.expiry, first.expiry)
})

test('cancelled order frees stock and can be ordered again', async () => {
  const pt = await as('NSE-10005'), ph = await as('pharmacist')
  const rx = (await call(pt, 'GET', '/my/prescriptions')).b[0], reserved = () => get('SELECT SUM(reserved) r FROM batches')!.r
  const r0 = reserved(), o = (await call(pt, 'POST', `/my/prescriptions/${rx.id}/pay`, { storeId: 'PC', method: 'Card' })).b
  assert.equal((await call(ph, 'POST', `/pharmacy/orders/${o.id}/cancel`, { reason: 'Damaged pack' })).s, 200)
  assert.equal(reserved(), r0)
  assert.equal((await call(pt, 'POST', `/my/prescriptions/${rx.id}/pay`, { storeId: 'P2', method: 'UPI' })).s, 200)
})

test('transfer between pharmacies keeps total stock correct', async () => {
  const c = await as('pharmacist'), s1 = await as('pharmacist1'), total = () => get('SELECT SUM(qty) q FROM batches WHERE medicine_id=2')!.q, t0 = total()
  assert.equal((await call(s1, 'POST', '/pharmacy/transfers', { medicineId: 2, from: 'PC', to: 'P1', qty: 999999 })).s, 400)
  const t = all(`SELECT * FROM transfers WHERE status='requested'`)[0]
  assert.equal((await call(s1, 'POST', `/pharmacy/transfers/${t.id}/send`)).s, 403, 'only the sending store sends')
  assert.equal((await call(c, 'POST', `/pharmacy/transfers/${t.id}/send`)).s, 200); assert.equal(total(), t0 - 500)
  assert.equal((await call(c, 'POST', `/pharmacy/transfers/${t.id}/receive`)).s, 403)
  assert.equal((await call(s1, 'POST', `/pharmacy/transfers/${t.id}/receive`)).s, 200); assert.equal(total(), t0)
  assert.equal((await call(s1, 'POST', `/pharmacy/transfers/${t.id}/receive`)).s, 409)
})

test('ICU: alert on worsening, own-bed access only, camera pause', async () => {
  const nurse = await as('nurse'), fam = await as('NSE-10010'), outsider = await as('NSE-10001')
  assert.equal((await call(outsider, 'GET', '/my/icu')).b.bed, null)
  assert.equal((await call(outsider, 'GET', '/icu')).s, 403)
  assert.equal((await call(await as('reception'), 'GET', '/icu/6')).s, 403)
  await call(nurse, 'POST', '/icu/6/simulate', { mode: 'worsening' }); for (let i = 0; i < 90; i++) tick()
  const al = (await call(nurse, 'GET', '/icu')).b.alerts.filter((x: any) => x.bed === 6)
  assert.ok(al.some((x: any) => x.vital === 'spo2' && x.level === 'critical'))
  assert.equal((await call(nurse, 'POST', `/icu/alerts/${al[0].id}/ack`)).s, 200)
  await call(nurse, 'POST', '/icu/6/camera', { paused: true })
  const own = (await call(fam, 'GET', '/my/icu')).b.bed
  assert.equal(own.bed, 6); assert.equal(own.camera_paused, 1); assert.equal(own.notes, undefined)
  const out = (await call(await as('admin'), 'POST', '/simulator/read', { tag: '836140', zone: 'CAFE' })).b
  assert.equal(out.result, 'safety')
})

test('demo logins open the right account, and only listed ones', async () => {
  assert.deepEqual((await call(null, 'GET', '/public')).b.shortcuts, SHORTCUTS)
  for (const { id } of SHORTCUTS) {
    const { s, b } = await call(null, 'POST', '/demo-login', { id }); assert.equal(s, 200, id)
    const me = (await call(b.token, 'GET', '/me')).b
    if (id.startsWith('NSE-')) assert.equal(me.uhid, id); else assert.equal(get('SELECT username FROM users WHERE id=?', me.id)!.username, id)
  }
  for (const id of ['NSE-10002', 'doctor2', 'nobody', '', null]) assert.equal((await call(null, 'POST', '/demo-login', { id })).s, 404, String(id))
})

test('admin creates a user and chooses modules; the server enforces the choice', async () => {
  const admin = await as('admin'), base = { name: 'Pharma Demo', username: 'pharma', role: 'pharmacist', storeId: 'P1', password: 'pharma-pass-1' }
  assert.equal((await call(admin, 'POST', '/admin/users', { ...base, modules: [] })).s, 400)
  assert.equal((await call(admin, 'POST', '/admin/users', { ...base, modules: ['nothing'] })).s, 400)
  const { id } = (await call(admin, 'POST', '/admin/users', { ...base, modules: ['orders', 'tracking'] })).b
  const ph = (await call(null, 'POST', '/login', { kind: 'staff', name: 'pharma', secret: base.password })).b
  assert.deepEqual(ph.me.modules, ['tracking', 'orders'])
  const code = async (t: string, u: string) => (await call(t, 'GET', u)).s
  for (const [u, s] of [['/pharmacy/orders', 200], ['/tracking/live', 200], ['/pharmacy/transfers', 403], ['/pharmacy/summary', 403], ['/patients', 403], ['/patients/1', 403], ['/tracking/log', 403], ['/icu', 403], ['/admin/users', 403], ['/admin/audit', 403]] as const) assert.equal(await code(ph.token, u), s, u)
  assert.equal((await call(ph.token, 'POST', '/pharmacy/receive', {})).s, 403)
  assert.equal((await call(ph.token, 'POST', `/admin/users/${id}/modules`, { modules: ['stock'] })).s, 403)
  // Changes apply to the open session at once.
  assert.equal((await call(admin, 'POST', `/admin/users/${id}/modules`, { modules: ['summary'] })).s, 200)
  assert.deepEqual([await code(ph.token, '/pharmacy/orders'), await code(ph.token, '/pharmacy/summary')], [403, 200])
  assert.equal((await call(admin, 'POST', `/admin/users/${id}/modules`, { modules: [] })).s, 400)
  // Everyone with the role, and no way to lock yourself out.
  assert.equal((await call(admin, 'POST', `/admin/users/${id}/modules`, { modules: ['orders', 'stock'], everyone: true })).b.changed, 4)
  assert.equal(await code(await as('pharmacist'), '/pharmacy/transfers'), 403)
  const me = (await call(admin, 'GET', '/me')).b
  assert.equal((await call(admin, 'POST', `/admin/users/${me.id}/modules`, { modules: ['overview'] })).s, 400)
  // Starting the presentation again keeps logins and their modules.
  restart(); assert.deepEqual((await call(ph.token, 'GET', '/me')).b.modules, ['orders', 'stock'])
  assert.equal((await call(admin, 'POST', `/admin/users/${me.id}/modules`, { modules: me.modules })).s, 200)
  const p = (await call(admin, 'GET', '/admin/users')).b.find((u: any) => u.username === 'pharmacist')
  await call(admin, 'POST', `/admin/users/${p.id}/modules`, { modules: ['orders', 'stock', 'transfers'], everyone: true })
  assert.equal(get("SELECT COUNT(*) n FROM users WHERE role='pharmacist' AND modules IS NOT NULL")!.n, 0, 'the standard set is stored as standard')
})

test('admin creates a new role with any modules', async () => {
  const admin = await as('admin'), add = (x: object) => call(admin, 'POST', '/admin/users', { name: 'Lab Person', password: 'lab-pass-123', role: 'staff', title: 'Lab technician', modules: ['queue', 'icu'], ...x })
  assert.equal((await add({ username: 'lab0', title: '' })).s, 400); assert.equal((await add({ username: 'lab0', title: 'doctor' })).s, 400)
  const a = await add({ username: 'lab1' }), b = await add({ username: 'lab2', title: 'lab TECHNICIAN' }); assert.deepEqual([a.s, b.s], [200, 200])
  const login = async (name: string) => (await call(null, 'POST', '/login', { kind: 'staff', name, secret: 'lab-pass-123' })).b
  const l1 = await login('lab1'), l2 = await login('lab2'), code = async (t: string, u: string) => (await call(t, 'GET', u)).s
  assert.deepEqual([l1.me.title, l2.me.title, l1.me.modules], ['Lab technician', 'Lab technician', ['queue', 'icu']])
  assert.deepEqual([await code(l1.token, '/queue?zone=LAB'), await code(l1.token, '/icu'), await code(l1.token, '/pharmacy/orders'), await code(l1.token, '/admin/users')], [200, 200, 403, 403])
  assert.equal((await call(l1.token, 'POST', '/icu/6/note', { text: 'Hello' })).s, 403, 'treating ICU patients stays with doctors and nurses')
  // Every module can be given, except that prescribing still needs a doctor.
  const all = (await call(admin, 'GET', '/me')).b.modules.concat('today', 'queue', 'orders')
  assert.equal((await call(admin, 'POST', `/admin/users/${a.b.id}/modules`, { modules: all, everyone: true })).b.changed, 2)
  for (const u of ['/admin/overview', '/admin/users', '/admin/audit', '/pharmacy/orders', '/pharmacy/summary', '/tracking/log', '/patients']) assert.equal(await code(l2.token, u), 200, u)
  assert.equal((await call(l2.token, 'POST', '/prescriptions', {})).s, 403)
  // One pharmacy, or all of them.
  const stores = async () => new Set((await call(l1.token, 'GET', '/pharmacy/orders')).b.map((o: any) => o.store_id))
  assert.ok((await stores()).size > 1)
  await call(admin, 'POST', `/admin/users/${a.b.id}/modules`, { modules: ['orders'], storeId: 'P1' }); assert.deepEqual([...await stores()], ['P1'])
  // Patient details without a medical or pharmacy module do not include prescriptions.
  await call(admin, 'POST', `/admin/users/${a.b.id}/modules`, { modules: ['patients'] }); assert.equal((await call(l1.token, 'GET', '/patients/1')).b.prescriptions, null)
  assert.equal((await call(l1.token, 'POST', '/patients/1/pin', {})).s, 403)
  restart(); assert.equal((await call(l1.token, 'GET', '/me')).b.title, 'Lab technician')
})

test('access rules, sign-in throttle, gateway key', async () => {
  const pt = await as('NSE-10001'), rec = await as('reception')
  for (const u of ['/patients', '/admin/overview', '/pharmacy/orders', '/tracking/live']) assert.equal((await call(pt, 'GET', u)).s, 403, u)
  assert.equal((await call(null, 'GET', '/my/home')).s, 401)
  const p = (await call(rec, 'GET', '/patients/1')).b; assert.equal(p.prescriptions, null); assert.equal(p.pin, undefined)
  let last = 0; for (let i = 0; i < 7; i++) last = (await call(null, 'POST', '/login', { kind: 'staff', name: 'nurse', secret: 'x' })).s
  assert.equal(last, 429)
  assert.equal((await call(null, 'POST', '/gateway/read', { tag: '482915', reader: 'GW-003' })).s, 401)
})
