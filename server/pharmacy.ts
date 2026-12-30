import { randomInt, randomBytes } from 'node:crypto'
import { addDays, all, audit, dayOf, dayStart, fail, get, now, run, tx, type Row } from './db.ts'
import { notifyPatient, publish } from './live.ts'
import type { Me } from './auth.ts'

const int = (v: unknown, label: string, max = 100000) => { const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > max) fail(`${label} must be a whole number from 1 to ${max.toLocaleString('en-IN')}.`); return n }
const store = (id: unknown) => get('SELECT * FROM stores WHERE id=?', String(id ?? '')) ?? fail('Choose a pharmacy.')
const medicine = (id: unknown) => get('SELECT * FROM medicines WHERE id=?', Number(id)) ?? fail('Choose a medicine.')
export const free = (medId: number, storeId: string) => Number(get('SELECT COALESCE(SUM(qty-reserved),0) n FROM batches WHERE medicine_id=? AND store_id=? AND expiry>?', medId, storeId, dayOf())!.n)
/** Pharmacists act for their own store only; the admin can act for any store. */
/** A login without a pharmacy of its own works in all of them. */
const mine = (me: Me, storeId: string) => { if (me.storeId && me.storeId !== storeId) fail('This belongs to another pharmacy.', 403) }
const log = (medId: number, storeId: string, batch: string, change: number, kind: string, ref: string, who: string) => run('INSERT INTO ledger(at,medicine_id,store_id,batch_no,change,kind,ref,actor) VALUES(?,?,?,?,?,?,?,?)', now(), medId, storeId, batch, change, kind, ref, who)

/** First-expiry-first-out: which batches to take a quantity from. */
function pick(medId: number, storeId: string, qty: number, name: string) {
  const out: { batch: Row; qty: number }[] = []
  let left = qty
  for (const b of all('SELECT * FROM batches WHERE medicine_id=? AND store_id=? AND expiry>? AND qty>reserved ORDER BY expiry,id', medId, storeId, dayOf())) {
    const n = Math.min(left, b.qty - b.reserved); out.push({ batch: b, qty: n }); left -= n; if (!left) break
  }
  if (left) fail(`Not enough ${name} in this pharmacy. ${qty - left} available, ${qty} needed.`, 409)
  return out
}

export const stores = () => all('SELECT * FROM stores ORDER BY rowid')
export function stock(): Row[] {
  const soon = addDays(90), today = dayOf(), ss = stores()
  const batches = all('SELECT * FROM batches WHERE qty>0 ORDER BY expiry')
  return all('SELECT * FROM medicines ORDER BY name').map(m => {
    const own = batches.filter(b => b.medicine_id === m.id)
    const byStore: Row = {}
    for (const s of ss) {
      const b = own.filter(x => x.store_id === s.id), good = b.filter(x => x.expiry > today)
      const available = good.reduce((n, x) => n + x.qty - x.reserved, 0)
      byStore[s.id] = { available, reserved: good.reduce((n, x) => n + x.reserved, 0), expired: b.filter(x => x.expiry <= today).reduce((n, x) => n + x.qty, 0), nearest: good[0]?.expiry ?? null, soon: !!good[0] && good[0].expiry <= soon, low: available <= m.reorder_level, batches: b }
    }
    return { ...m, stores: byStore, total: Object.values(byStore).reduce((n: number, x: any) => n + x.available, 0) }
  })
}
export function receive(b: Row, me: Me) {
  const s = store(b.storeId), m = medicine(b.medicineId); mine(me, s.id)
  const qty = int(b.qty, 'Quantity'), no = String(b.batchNo ?? '').trim().toUpperCase(), exp = String(b.expiry ?? '')
  if (!/^[A-Z0-9-]{2,20}$/.test(no)) fail('Enter the batch number printed on the pack.')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(exp) || exp <= dayOf()) fail('The expiry date must be in the future.')
  tx(() => {
    const old = get('SELECT * FROM batches WHERE medicine_id=? AND store_id=? AND batch_no=?', m.id, s.id, no)
    if (old && old.expiry !== exp) fail(`Batch ${no} is already recorded with expiry ${old.expiry}.`)
    if (old) run('UPDATE batches SET qty=qty+? WHERE id=?', qty, old.id)
    else run('INSERT INTO batches(medicine_id,store_id,batch_no,expiry,qty) VALUES(?,?,?,?,?)', m.id, s.id, no, exp, qty)
    log(m.id, s.id, no, qty, 'received', '', me.name); audit(me, 'Received stock', `${qty} ${m.name} ${m.strength}, batch ${no}, ${s.name}`)
  })
  publish('pharmacy', { staffOnly: true })
}
export function adjust(b: Row, me: Me) {
  const bt = get('SELECT b.*, m.name, m.strength FROM batches b JOIN medicines m ON m.id=b.medicine_id WHERE b.id=?', Number(b.batchId)) ?? fail('Batch not found.', 404); mine(me, bt.store_id)
  const counted = Number(b.counted), reason = String(b.reason ?? '').trim()
  if (!Number.isInteger(counted) || counted < 0 || counted > 100000) fail('Enter the quantity you counted.')
  if (counted < bt.reserved) fail(`${bt.reserved} are reserved for paid orders, so the count cannot be lower.`)
  if (reason.length < 3) fail('Give a reason for the correction.')
  tx(() => { run('UPDATE batches SET qty=? WHERE id=?', counted, bt.id); log(bt.medicine_id, bt.store_id, bt.batch_no, counted - bt.qty, 'count', reason, me.name); audit(me, 'Corrected stock', `${bt.name} ${bt.strength} batch ${bt.batch_no}: ${bt.qty} to ${counted}. ${reason}`) })
  publish('pharmacy', { staffOnly: true })
}

// ---------- transfers ----------
export const transfers = () => all(`SELECT t.*, m.name medicine, m.strength, m.unit, a.name from_name, b.name to_name FROM transfers t JOIN medicines m ON m.id=t.medicine_id JOIN stores a ON a.id=t.from_store JOIN stores b ON b.id=t.to_store ORDER BY t.id DESC LIMIT 200`)
export function requestTransfer(b: Row, me: Me) {
  const m = medicine(b.medicineId), from = store(b.from), to = store(b.to), qty = int(b.qty, 'Quantity'); mine(me, to.id)
  if (from.id === to.id) fail('Choose two different pharmacies.')
  if (free(m.id, from.id) < qty) fail(`${from.name} has only ${free(m.id, from.id)} available.`, 409)
  const r = run('INSERT INTO transfers(medicine_id,from_store,to_store,qty,note,requested_by,requested_at) VALUES(?,?,?,?,?,?,?)', m.id, from.id, to.id, qty, String(b.note ?? '').slice(0, 200) || null, me.name, now())
  audit(me, 'Requested transfer', `TR-${r.id}: ${qty} ${m.name} ${m.strength}, ${from.name} to ${to.name}`); publish('pharmacy', { staffOnly: true })
}
export function stepTransfer(id: number, step: string, me: Me) {
  tx(() => {
    const t = get('SELECT t.*, m.name FROM transfers t JOIN medicines m ON m.id=t.medicine_id WHERE t.id=?', id) ?? fail('Transfer not found.', 404)
    if (step === 'send' || step === 'reject') {
      mine(me, t.from_store); if (t.status !== 'requested') fail('This request was already handled.', 409)
      if (step === 'reject') run(`UPDATE transfers SET status='rejected', sent_by=?, sent_at=? WHERE id=?`, me.name, now(), id)
      else {
        const take = pick(t.medicine_id, t.from_store, t.qty, t.name)
        for (const p of take) { run('UPDATE batches SET qty=qty-? WHERE id=?', p.qty, p.batch.id); log(t.medicine_id, t.from_store, p.batch.batch_no, -p.qty, 'transfer out', `TR-${id}`, me.name) }
        run(`UPDATE transfers SET status='in_transit', sent_by=?, sent_at=?, batches=? WHERE id=?`, me.name, now(), JSON.stringify(take.map(p => ({ no: p.batch.batch_no, expiry: p.batch.expiry, qty: p.qty }))), id)
      }
    } else if (step === 'receive') {
      mine(me, t.to_store); if (t.status !== 'in_transit') fail('This transfer is not on its way.', 409)
      for (const p of JSON.parse(t.batches)) {
        run('INSERT INTO batches(medicine_id,store_id,batch_no,expiry,qty) VALUES(?,?,?,?,?) ON CONFLICT(medicine_id,store_id,batch_no) DO UPDATE SET qty=qty+excluded.qty', t.medicine_id, t.to_store, p.no, p.expiry, p.qty)
        log(t.medicine_id, t.to_store, p.no, p.qty, 'transfer in', `TR-${id}`, me.name)
      }
      run(`UPDATE transfers SET status='received', received_by=?, received_at=? WHERE id=?`, me.name, now(), id)
    } else fail('Unknown step.')
    audit(me, `Transfer ${step}`, `TR-${id}: ${t.qty} ${t.name}`)
  })
  publish('pharmacy', { staffOnly: true })
}

// ---------- prescriptions ----------
export function prescribe(b: Row, me: Me) {
  const p = get('SELECT * FROM patients WHERE id=?', Number(b.patientId)) ?? fail('Patient not found.', 404)
  const s = store(b.storeId), diagnosis = String(b.diagnosis ?? '').trim()
  if (diagnosis.length < 3) fail('Enter the diagnosis.')
  const items: Row[] = Array.isArray(b.items) ? b.items : []
  if (!items.length || items.length > 20) fail('Add at least one medicine.')
  if (new Set(items.map(i => Number(i.medicineId))).size !== items.length) fail('The same medicine is listed twice.')
  let bookingId: number | null = null
  if (b.bookingId) { const k = get('SELECT * FROM bookings WHERE id=? AND patient_id=?', Number(b.bookingId), p.id) ?? fail('Booking not found.', 404); bookingId = k.id }
  const id = tx(() => {
    const r = run('INSERT INTO prescriptions(patient_id,doctor_id,booking_id,store_id,diagnosis,advice,created_at) VALUES(?,?,?,?,?,?,?)', p.id, me.id, bookingId, s.id, diagnosis.slice(0, 300), String(b.advice ?? '').slice(0, 1000) || null, now())
    for (const i of items) {
      const m = medicine(i.medicineId), dose = String(i.dose ?? '').trim(); if (!dose) fail(`Choose how often to take ${m.name}.`)
      run('INSERT INTO rx_items(prescription_id,medicine_id,qty,dose,days,instructions) VALUES(?,?,?,?,?,?)', r.id, m.id, int(i.qty, `Quantity of ${m.name}`, 1000), dose.slice(0, 40), int(i.days, 'Days', 365), String(i.instructions ?? '').slice(0, 120) || null)
    }
    audit(me, 'Prescribed', `RX-${r.id} for ${p.name} (${p.uhid})`); return r.id
  })
  notifyPatient(p.id, 'info', 'New prescription', `${me.name} sent you a prescription. Review and pay to get your pickup token.`)
  publish('pharmacy', { patientId: p.id }); return id
}
export function prescriptions(patientId: number): Row[] {
  const ss = stores()
  return all(`SELECT r.*, u.name doctor, u.specialty, s.name store, s.zone_id FROM prescriptions r JOIN users u ON u.id=r.doctor_id JOIN stores s ON s.id=r.store_id WHERE r.patient_id=? ORDER BY r.id DESC`, patientId).map(r => {
    const items = all('SELECT i.*, m.name, m.strength, m.form, m.unit, m.price_paise FROM rx_items i JOIN medicines m ON m.id=i.medicine_id WHERE prescription_id=?', r.id)
    const order = get(`${ORDER_SQL} WHERE o.prescription_id=? ORDER BY o.id DESC LIMIT 1`, r.id) ?? null
    return { ...r, items, total: items.reduce((n, i) => n + i.qty * i.price_paise, 0), order, options: r.status === 'unpaid' ? ss.map(s => ({ id: s.id, name: s.name, zone_id: s.zone_id, missing: items.filter(i => free(i.medicine_id, s.id) < i.qty).map(i => i.name) })) : [] }
  })
}

// ---------- paid orders and pickup tokens ----------
const ORDER_SQL = `SELECT o.*, p.name patient, p.uhid, p.allergies, p.phone, s.name store, s.zone_id, u.name doctor, r.diagnosis, (SELECT code FROM tags t WHERE t.patient_id=p.id AND t.released_at IS NULL) tag
  FROM orders o JOIN patients p ON p.id=o.patient_id JOIN stores s ON s.id=o.store_id JOIN prescriptions r ON r.id=o.prescription_id JOIN users u ON u.id=r.doctor_id`
export function pay(rxId: number, storeId: string, method: string, me: Me) {
  if (!['UPI', 'Card', 'Net banking'].includes(method)) fail('Choose how to pay.')
  const s = store(storeId)
  const order = tx(() => {
    const r = get('SELECT * FROM prescriptions WHERE id=? AND patient_id=?', rxId, me.id) ?? fail('Prescription not found.', 404)
    if (r.status !== 'unpaid') fail('This prescription is already paid.', 409)
    const items = all('SELECT i.*, m.name, m.price_paise FROM rx_items i JOIN medicines m ON m.id=i.medicine_id WHERE prescription_id=?', rxId)
    const amount = items.reduce((n, i) => n + i.qty * i.price_paise, 0)
    let token = ''
    do token = `${s.prefix}-${randomInt(1000, 10000)}`; while (get('SELECT 1 x FROM orders WHERE token=? AND paid_at>=?', token, dayStart()) || get(`SELECT 1 x FROM orders WHERE token=? AND status IN('placed','packing','ready')`, token))
    const o = run('INSERT INTO orders(prescription_id,patient_id,store_id,token,amount_paise,method,payment_ref,paid_at) VALUES(?,?,?,?,?,?,?,?)', rxId, me.id, s.id, token, amount, method, `SIM${randomBytes(5).toString('hex').toUpperCase()}`, now())
    for (const i of items) for (const t of pick(i.medicine_id, s.id, i.qty, i.name)) {
      run('UPDATE batches SET reserved=reserved+? WHERE id=?', t.qty, t.batch.id)
      run('INSERT INTO allocations VALUES(?,?,?,?)', o.id, t.batch.id, i.medicine_id, t.qty)
    }
    run(`UPDATE prescriptions SET status='ordered', store_id=? WHERE id=?`, s.id, rxId)
    audit(me, 'Paid (simulated)', `RX-${rxId}, token ${token}, Rs ${(amount / 100).toFixed(2)}`)
    return { id: o.id, token }
  })
  notifyPatient(me.id, 'success', `Order placed: token ${order.token}`, `${s.name} has your order. We will tell you when it is ready.`)
  publish('pharmacy', { patientId: me.id }); return order
}
export function orders(me: Me) {
  const w = me.storeId ? 'AND o.store_id=?' : ''
  return all(`${ORDER_SQL} WHERE (o.status IN('placed','packing','ready') OR o.paid_at>=?) ${w} ORDER BY o.id DESC LIMIT 200`, ...[dayStart(), ...(w ? [me.storeId!] : [])]).map(withItems)
}
const withItems = (o: Row) => ({ ...o, items: all(`SELECT i.qty, i.dose, i.days, i.instructions, m.name, m.strength, m.form, m.unit, m.high_alert, (SELECT group_concat(b.batch_no||' x'||a.qty, ', ') FROM allocations a JOIN batches b ON b.id=a.batch_id WHERE a.order_id=? AND a.medicine_id=m.id) batches FROM rx_items i JOIN medicines m ON m.id=i.medicine_id WHERE i.prescription_id=?`, o.id, o.prescription_id) })
export function findToken(raw: string, me: Me) {
  const t = raw.trim().toUpperCase().replace(/\s+/g, '')
  const hits = all(`${ORDER_SQL} WHERE (o.token=? OR substr(o.token,instr(o.token,'-')+1)=?) AND (o.status IN('placed','packing','ready') OR o.paid_at>=?) ORDER BY o.id DESC`, t, t, dayStart())
  const own = hits.find(o => !me.storeId || o.store_id === me.storeId)
  if (own) return withItems(own)
  return fail(hits[0] ? `This order is waiting at ${hits[0].store}, not here.` : 'No order found with that token. Ask the patient to check the number.', 404)
}
export function stepOrder(id: number, step: string, b: Row, me: Me) {
  const o = get(`${ORDER_SQL} WHERE o.id=?`, id) ?? fail('Order not found.', 404); mine(me, o.store_id)
  tx(() => {
    const st = get('SELECT status FROM orders WHERE id=?', id)!.status
    const need = (x: string[]) => { if (!x.includes(st)) fail('This order has already moved on. Refresh and check its status.', 409) }
    if (step === 'pack') { need(['placed']); run(`UPDATE orders SET status='packing', packing_at=?, handled_by=? WHERE id=?`, now(), me.name, id) }
    else if (step === 'ready') { need(['packing']); run(`UPDATE orders SET status='ready', ready_at=?, handled_by=? WHERE id=?`, now(), me.name, id) }
    else if (step === 'handover') {
      need(['ready'])
      const typed = String(b.token ?? '').trim().toUpperCase()
      if (typed !== o.token && typed !== o.token.split('-')[1]) fail('The token does not match this order.')
      for (const a of all('SELECT a.*, b.batch_no FROM allocations a JOIN batches b ON b.id=a.batch_id WHERE order_id=?', id)) {
        run('UPDATE batches SET reserved=reserved-?, qty=qty-? WHERE id=?', a.qty, a.qty, a.batch_id); log(a.medicine_id, o.store_id, a.batch_no, -a.qty, 'dispensed', o.token, me.name)
      }
      run(`UPDATE orders SET status='collected', collected_at=?, handled_by=? WHERE id=?`, now(), me.name, id); run(`UPDATE prescriptions SET status='collected' WHERE id=?`, o.prescription_id)
    } else if (step === 'cancel') {
      need(['placed', 'packing', 'ready']); const reason = String(b.reason ?? '').trim(); if (reason.length < 3) fail('Give a reason for cancelling.')
      for (const a of all('SELECT * FROM allocations WHERE order_id=?', id)) run('UPDATE batches SET reserved=reserved-? WHERE id=?', a.qty, a.batch_id)
      run(`UPDATE orders SET status='cancelled', cancelled_at=?, cancel_reason=?, handled_by=? WHERE id=?`, now(), reason.slice(0, 200), me.name, id); run(`UPDATE prescriptions SET status='unpaid' WHERE id=?`, o.prescription_id)
    } else fail('Unknown step.')
    audit(me, `Order ${step}`, `Token ${o.token}, ${o.patient}`)
  })
  const msg: Record<string, [any, string, string]> = {
    pack: ['info', 'Your medicines are being packed', `Token ${o.token} at ${o.store}.`],
    ready: ['success', 'Your medicines are ready', `Go to ${o.store} and tell them token ${o.token}.`],
    handover: ['success', 'Medicines collected', `Token ${o.token} is complete. Follow the dose instructions on your prescription.`],
    cancel: ['warning', `Order ${o.token} was cancelled`, `Your simulated payment is reversed. You can order again from another pharmacy.`],
  }
  notifyPatient(o.patient_id, ...msg[step]); publish('pharmacy', { patientId: o.patient_id })
}

export function summary() {
  const st = stock(), ss = stores(), soon = addDays(90)
  const day = dayStart()
  return {
    stores: ss.map(s => {
      const lines = st.map(m => ({ m, x: m.stores[s.id] }))
      const o = get(`SELECT COUNT(*) n, COALESCE(SUM(amount_paise),0) v FROM orders WHERE store_id=? AND paid_at>=? AND status<>'cancelled'`, s.id, day)!
      return { ...s, value: lines.reduce((n, l) => n + (l.x.available + l.x.reserved) * l.m.price_paise, 0), units: lines.reduce((n, l) => n + l.x.available + l.x.reserved, 0), low: lines.filter(l => l.x.low).length, expiring: lines.filter(l => l.x.soon).length, orders: o.n, sales: o.v,
        waiting: get(`SELECT COUNT(*) n FROM orders WHERE store_id=? AND status IN('placed','packing','ready')`, s.id)!.n }
    }),
    low: st.flatMap(m => ss.filter(s => m.stores[s.id].low).map(s => ({ medicineId: m.id, medicine: `${m.name} ${m.strength}`, unit: m.unit, store: s.name, storeId: s.id, available: m.stores[s.id].available, level: m.reorder_level, donor: ss.filter(d => d.id !== s.id && m.stores[d.id].available > m.reorder_level * 1.5).sort((a, b) => m.stores[b.id].available - m.stores[a.id].available)[0]?.name ?? null }))),
    expiring: all(`SELECT b.*, m.name||' '||m.strength medicine, m.unit, s.name store FROM batches b JOIN medicines m ON m.id=b.medicine_id JOIN stores s ON s.id=b.store_id WHERE b.qty>0 AND b.expiry<=? ORDER BY b.expiry`, soon),
    top: all(`SELECT m.name||' '||m.strength medicine, m.unit, SUM(-l.change) qty FROM ledger l JOIN medicines m ON m.id=l.medicine_id WHERE l.kind='dispensed' GROUP BY m.id ORDER BY qty DESC LIMIT 6`),
    patients: all(`SELECT p.id, p.name, p.uhid, COUNT(o.id) orders, SUM(o.amount_paise) spent, MAX(o.paid_at) last FROM orders o JOIN patients p ON p.id=o.patient_id WHERE o.status<>'cancelled' GROUP BY p.id ORDER BY last DESC LIMIT 100`),
    ledger: all(`SELECT l.*, m.name||' '||m.strength medicine, s.name store FROM ledger l JOIN medicines m ON m.id=l.medicine_id JOIN stores s ON s.id=l.store_id ORDER BY l.id DESC LIMIT 100`),
  }
}
