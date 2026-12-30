// The sample hospital must be complete and consistent whatever the day or hour of the presentation.
import { test } from 'node:test'
import assert from 'node:assert/strict'
process.env.DB_FILE = ':memory:'
const { seed, restart } = await import('../server/seed.ts')
const { all, get, dayOf, dayStart, run } = await import('../server/db.ts')
const { problems } = await import('../server/demo.ts')
const real = Date.now
const RealDate = Date
/** Makes the whole program believe it is another moment. */
function pretend(at: string) { const t = new RealDate(at).getTime(); globalThis.Date = class extends RealDate { constructor(...a: any[]) { if (a.length) super(...a as [any]); else super(t) } static now() { return t } } as DateConstructor }
const n = (sql: string, ...a: any[]) => Number(Object.values(get(sql, ...a)!)[0])
function check(label: string) {
  const d = dayOf(), s = dayStart(), now = new Date().toISOString()
  assert.deepEqual(problems, [], label)
  assert.equal(n(`SELECT COUNT(*) FROM (SELECT b.id FROM batches b LEFT JOIN ledger l ON l.medicine_id=b.medicine_id AND l.store_id=b.store_id AND l.batch_no=b.batch_no GROUP BY b.id HAVING b.qty<>COALESCE(SUM(l.change),0))`), 0, `${label}: ledger adds up to stock`)
  assert.equal(n(`SELECT COUNT(*) FROM batches b WHERE reserved<>(SELECT COALESCE(SUM(a.qty),0) FROM allocations a JOIN orders o ON o.id=a.order_id WHERE a.batch_id=b.id AND o.status IN('placed','packing','ready'))`), 0, `${label}: reservations match open orders`)
  assert.equal(n('SELECT COUNT(*) FROM ledger WHERE kind=\'opening\' AND change<=0'), 0, `${label}: opening stock is positive`)
  assert.equal(n('SELECT COUNT(*) FROM movements WHERE entered_at>? OR left_at<entered_at', now), 0, `${label}: nothing in the future`)
  assert.equal(n(`SELECT COUNT(*) FROM movements WHERE entered_at>=? AND result='wrong'`, s), 3, `${label}: three wrong-area events today`)
  assert.equal(n(`SELECT COUNT(*) FROM patients p WHERE (SELECT result FROM movements m WHERE m.patient_id=p.id ORDER BY id DESC LIMIT 1)='wrong' AND current_zone IS NOT NULL`), 0, `${label}: nobody is lost at the start`)
  const hero = get(`SELECT * FROM bookings WHERE patient_id=1 AND date=? AND service_id='OPD'`, d)!
  assert.equal(hero.status, 'booked', label); assert.equal(get('SELECT current_zone z FROM patients WHERE id=1')!.z, 'RECEPTION', label)
  assert.equal(n(`SELECT COUNT(*) FROM prescriptions WHERE patient_id=1 AND status='unpaid'`), 1, label)
  assert.equal(n('SELECT COUNT(*) FROM icu_beds WHERE patient_id IS NOT NULL'), 9, label)
  assert.equal(n(`SELECT COUNT(DISTINCT store_id) FROM orders WHERE paid_at>=?`, s), 3, `${label}: sales in every pharmacy today`)
  assert.ok(n(`SELECT COUNT(*) FROM orders WHERE status IN('placed','packing','ready')`) >= 5, `${label}: open pharmacy orders`)
  assert.ok(n('SELECT COUNT(*) FROM bookings WHERE date>?', d) >= 5, `${label}: upcoming bookings`)
}
for (const at of ['2027-01-04T08:10:00', '2027-01-04T09:30:00', '2027-01-05T13:00:00', '2027-01-08T17:30:00', '2027-01-09T20:30:00', '2027-01-10T11:00:00', '2027-01-11T00:40:00'])
  test(`starting the presentation at ${at}`, () => { pretend(at); try { if (get('SELECT 1 x FROM users')) restart(); else seed(); check(at) } finally { globalThis.Date = RealDate; assert.equal(Date.now, real) } })

test('left on overnight, the next day fills itself; the restart button clears everything added', () => {
  try {
    pretend('2027-02-02T15:00:00'); restart()
    run(`INSERT INTO patients(uhid,name,dob,sex,phone,pin,source,created_at) VALUES('NSE-19999','Added Live','1990-01-01','Other','9000000000','x','reception',?)`, new Date().toISOString())
    pretend('2027-02-03T07:30:00'); seed(); assert.equal(n('SELECT COUNT(*) FROM bookings WHERE date=? AND arrived_at IS NOT NULL', dayOf()), 0)
    pretend('2027-02-03T10:00:00'); seed(); check('next day'); const c = n('SELECT COUNT(*) FROM movements'); seed(); assert.equal(n('SELECT COUNT(*) FROM movements'), c, 'only once a day')
    assert.equal(n(`SELECT COUNT(*) FROM patients WHERE name='Added Live'`), 1); restart(); assert.equal(n(`SELECT COUNT(*) FROM patients WHERE name='Added Live'`), 0)
  } finally { globalThis.Date = RealDate }
})
