// Fictional sample hospital for presentations. Two weeks of visits are replayed through the real tracking,
// queue, pharmacy and ICU code with the clock set back, so every log, token, stock figure and total agrees.
import { addDays, all, audit, dayOf, db, get, ms, now, run, setClock } from './db.ts'
import type { Me } from './auth.ts'
import { quiet } from './live.ts'
import * as T from './tracking.ts'
import * as P from './pharmacy.ts'
import * as I from './icu.ts'

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR
type Cond = 'chemo' | 'hormone' | 'surgery' | 'infection' | 'blood' | 'stomach' | 'pain'
// name, date of birth, sex, blood group, allergy, wristband, home area, condition, usual doctor
type Person = [string, string, 'Female' | 'Male', string, string | null, string | null, string, Cond, string]
const PEOPLE: Person[] = [
  ['Ananya Kulkarni', '1984-03-12', 'Female', 'B+', 'Penicillin', '482915', 'Kharghar, Navi Mumbai', 'chemo', 'doctor'],
  ['Suresh Menon', '1961-08-30', 'Male', 'O+', null, '307264', 'Vashi, Navi Mumbai', 'surgery', 'doctor'],
  ['Kavita Sharma', '1975-11-05', 'Female', 'A+', null, '615038', 'Belapur, Navi Mumbai', 'stomach', 'doctor'],
  ['Mohammed Ansari', '1958-01-22', 'Male', 'AB+', 'Contrast dye', '729451', 'Panvel', 'pain', 'doctor2'],
  ['Lakshmi Pillai', '1969-06-17', 'Female', 'O-', null, '158376', 'Nerul, Navi Mumbai', 'chemo', 'doctor'],
  ['Deepak Yadav', '1990-09-09', 'Male', 'B+', null, '940582', 'Kalamboli', 'infection', 'doctor'],
  ['Rekha Jadhav', '1966-02-14', 'Female', 'A-', 'Sulfa drugs', '263817', 'Thane', 'surgery', 'doctor2'],
  ['Joseph Fernandes', '1953-12-01', 'Male', 'B-', null, '574209', 'Vasai', 'pain', 'doctor2'],
  ['Nandini Gupta', '1988-07-23', 'Female', 'O+', null, null, 'Airoli, Navi Mumbai', 'blood', 'doctor3'],
  ['Ramesh Iyer', '1957-04-04', 'Male', 'A+', 'Penicillin', '836140', 'Chembur, Mumbai', 'chemo', 'doctor'],
  ['Sunita Pawar', '1964-10-19', 'Female', 'B+', null, '491723', 'Pune', 'chemo', 'doctor'],
  ['Harish Chandra', '1949-05-28', 'Male', 'O+', null, '702658', 'Nashik', 'surgery', 'doctor2'],
  ['Fatima Khan', '1972-03-03', 'Female', 'AB-', null, '385906', 'Kurla, Mumbai', 'blood', 'doctor3'],
  ['Gopal Reddy', '1960-12-12', 'Male', 'A+', null, '614270', 'Solapur', 'surgery', 'doctor2'],
  ['Mary D’Souza', '1955-08-08', 'Female', 'O+', 'Latex', '927431', 'Bandra, Mumbai', 'surgery', 'doctor2'],
  ['Ashok Bhatt', '1968-01-31', 'Male', 'B+', null, '150849', 'Mulund, Mumbai', 'blood', 'doctor3'],
  ['Jyoti Rane', '1979-09-25', 'Female', 'A+', null, '468397', 'Alibag', 'stomach', 'doctor'],
  ['Balwant Singh', '1952-06-06', 'Male', 'O-', null, '793015', 'Ulhasnagar', 'pain', 'doctor'],
  ['Shalini Deshpande', '1971-04-18', 'Female', 'B+', null, null, 'Dombivli', 'hormone', 'doctor'],
  ['Vinod Chavan', '1963-07-02', 'Male', 'O+', null, null, 'Khopoli', 'surgery', 'doctor2'],
  ['Asha Mhatre', '1959-02-27', 'Female', 'A+', null, null, 'Uran', 'hormone', 'doctor'],
  ['Prakash Shetty', '1956-10-10', 'Male', 'B-', null, null, 'Ghatkopar, Mumbai', 'pain', 'doctor2'],
  ['Zainab Shaikh', '1983-12-21', 'Female', 'O+', null, null, 'Mumbra', 'blood', 'doctor3'],
  ['Manoj Tiwari', '1977-05-15', 'Male', 'AB+', null, null, 'Kalyan', 'infection', 'doctor'],
  ['Geeta Naik', '1965-08-08', 'Female', 'A-', 'Aspirin', null, 'Ratnagiri', 'hormone', 'doctor'],
  ['Rajendra More', '1954-03-30', 'Male', 'O+', null, null, 'Satara', 'chemo', 'doctor'],
  ['Pooja Saxena', '1992-01-11', 'Female', 'B+', null, null, 'Powai, Mumbai', 'stomach', 'doctor3'],
  ['Thomas Varghese', '1960-06-24', 'Male', 'A+', 'Sulfa drugs', null, 'Seawoods, Navi Mumbai', 'surgery', 'doctor2'],
  ['Sangeeta Bhosale', '1973-09-14', 'Female', 'O+', null, null, 'Karjat', 'chemo', 'doctor'],
  ['Imtiaz Pathan', '1967-11-19', 'Male', 'B+', null, null, 'Bhiwandi', 'pain', 'doctor2'],
  ['Usha Krishnan', '1958-04-01', 'Female', 'AB+', null, null, 'Matunga, Mumbai', 'hormone', 'doctor'],
  ['Nitin Gaikwad', '1986-02-08', 'Male', 'O-', null, null, 'Kamothe', 'blood', 'doctor3'],
  ['Hema Joshi', '1970-10-29', 'Female', 'A+', null, null, 'Borivali, Mumbai', 'chemo', 'doctor'],
  ['Santosh Kamble', '1974-07-07', 'Male', 'B+', null, null, 'Ambernath', 'stomach', 'doctor'],
  ['Rukmini Patel', '1951-12-16', 'Female', 'O+', null, null, 'Surat', 'pain', 'doctor2'],
  ['Arvind Mishra', '1962-05-05', 'Male', 'A+', null, null, 'Vikhroli, Mumbai', 'chemo', 'doctor'],
  ['Leena Rodrigues', '1981-03-26', 'Female', 'B-', 'Penicillin', null, 'Mira Road', 'stomach', 'doctor3'],
  ['Dattatray Sawant', '1957-09-03', 'Male', 'O+', null, null, 'Pen', 'surgery', 'doctor2'],
  ['Farhan Siddiqui', '1995-06-12', 'Male', 'AB+', null, null, 'Taloja', 'blood', 'doctor3'],
  ['Vaishali Kadam', '1976-08-20', 'Female', 'A+', null, null, 'Ulwe, Navi Mumbai', 'hormone', 'doctor'],
  ['Mahesh Agarwal', '1959-01-17', 'Male', 'B+', null, null, 'Andheri, Mumbai', 'surgery', 'doctor2'],
  ['Sarita Yelve', '1968-11-30', 'Female', 'O+', null, null, 'Roha', 'chemo', 'doctor'],
  ['Kiran Bendre', '1984-04-22', 'Male', 'A-', null, null, 'New Panvel', 'infection', 'doctor'],
  ['Meenakshi Nambiar', '1963-02-06', 'Female', 'B+', null, null, 'Sanpada, Navi Mumbai', 'hormone', 'doctor'],
  ['Rahul Wagh', '1989-10-04', 'Male', 'O+', null, null, 'Kharghar, Navi Mumbai', 'infection', 'doctor'],
  ['Parveen Qazi', '1978-07-28', 'Female', 'A+', null, null, 'Koparkhairane, Navi Mumbai', 'stomach', 'doctor3'],
  ['Govind Thakur', '1955-05-09', 'Male', 'B+', null, null, 'Badlapur', 'pain', 'doctor2'],
  ['Neha Salvi', '1991-12-02', 'Female', 'O+', null, null, 'Ghansoli, Navi Mumbai', 'blood', 'doctor3'],
]
/** The last four patients register today. */
const NEW_TODAY = 45
// medicine number, times a day, days, instructions, quantity when it is not counted per dose. Sample regimens only.
type Item = [number, string, number, string, number?]
const CARE: Record<Cond, { reason: string; dx: string; advice: string; rx: Item[] }> = {
  chemo: { reason: 'Review after chemotherapy', dx: 'Nausea after chemotherapy', advice: 'Drink plenty of water. Come back if you have a fever above 38 °C.', rx: [[1, '1-0-1', 5, 'Before food'], [9, '1-0-0', 10, 'Before breakfast'], [8, '1-0-0', 3, 'After food']] },
  hormone: { reason: 'Hormone therapy review', dx: 'Breast cancer, hormone therapy', advice: 'Take it at the same time every day. Do not stop without speaking to us.', rx: [[7, '1-0-0', 30, 'After food']] },
  surgery: { reason: 'Follow-up after surgery', dx: 'Recovery after surgery', advice: 'Keep the wound dry. Call us if it is red, swollen or painful.', rx: [[2, '1-1-1', 5, 'After food'], [9, '1-0-0', 5, 'Before breakfast']] },
  infection: { reason: 'Fever and sore throat', dx: 'Throat infection', advice: 'Finish the full course even if you feel better.', rx: [[11, '1-0-1', 5, 'After food'], [2, '1-0-1', 3, 'After food']] },
  blood: { reason: 'Low blood count', dx: 'Folate deficiency anaemia', advice: 'Repeat the blood count in 4 weeks.', rx: [[13, '1-0-0', 30, 'After food']] },
  stomach: { reason: 'Poor appetite and acidity', dx: 'Acidity', advice: 'Eat small meals often. Avoid spicy food.', rx: [[9, '1-0-0', 14, 'Before breakfast'], [12, '1-0-1', 3, 'Before food']] },
  pain: { reason: 'Pain review', dx: 'Constipation with pain medicine', advice: 'Eat more fibre and drink plenty of water.', rx: [[14, '0-0-1', 10, 'With water', 1], [2, '1-0-1', 5, 'After food']] },
}
const ICU: [number, number, string, string, string][] = [
  [1, 11, 'Sepsis after chemotherapy', 'High-flow oxygen', 'Fever is settling. Continue antibiotics and repeat blood culture tomorrow.'],
  [2, 12, 'After oesophageal surgery', 'Ventilator', 'Planned to reduce ventilator support this evening if readings stay steady.'],
  [3, 13, 'Low blood counts with fever', 'Nasal oxygen', 'Platelets arranged from the blood bank. Watch for bleeding.'],
  [5, 14, 'After liver surgery', 'Ventilator', 'Drain output is normal. Check liver function in the morning.'],
  [6, 10, 'Pneumonia with lung cancer', 'High-flow oxygen', 'Continue high-flow oxygen. Repeat blood gas in 4 hours and call me if oxygen falls below 92%.'],
  [8, 15, 'After abdominal surgery', 'Nasal oxygen', 'Latex allergy: use latex-free gloves only. Start sips of water.'],
  [11, 16, 'Tumour lysis syndrome', 'Room air', 'Potassium is coming down. Repeat it in 6 hours.'],
  [12, 17, 'Severe dehydration', 'Room air', 'Improving on fluids. Can move to the ward tomorrow.'],
  [15, 18, 'Heart rhythm monitoring', 'Nasal oxygen', 'No irregular rhythm since last night. Continue monitoring.'],
]
const NURSE_NOTES = ['Position changed. Patient is comfortable.', 'Family updated through the app and by phone.', 'Medicines given on time. Slept for 3 hours.']

/** Repeatable "random" numbers, so every fresh start tells the same story. */
let state = 1
const rnd = () => { state = (state * 48271) % 2147483647; return state / 2147483647 }
const oneOf = <X>(a: X[]) => a[Math.floor(rnd() * a.length)]

const staff = (username: string): Me => { const u = get('SELECT * FROM users WHERE username=?', username)!; return { id: u.id, name: u.name, role: u.role, storeId: u.store_id } }
const patientMe = (pid: number): Me => ({ id: pid, name: PEOPLE[pid - 1][0], role: 'patient' })
const bandOf = (pid: number) => PEOPLE[pid - 1][5] ?? String(100000 + (pid * 102947) % 899999)
const PHARMACIST: Record<string, string> = { PC: 'pharmacist', P1: 'pharmacist1', P2: 'pharmacist2' }
const PHARM_ZONE: Record<string, string> = { PC: 'PHARM_C', P1: 'PHARM_1', P2: 'PHARM_2' }
const see = (pid: number, zone: string) => T.readTag(bandOf(pid), T.readerOf(zone))
const isIn = (pid: number) => !!get('SELECT 1 x FROM tags WHERE patient_id=? AND released_at IS NULL', pid)

export const problems: string[] = []
let events: [number, () => void][] = []
const on = (at: number, fn: () => void) => { events.push([at, fn]) }
function play() {
  events.sort((a, b) => a[0] - b[0])
  try { for (const [at, fn] of events) { setClock(Math.min(at, realNow)); try { fn() } catch (e) { problems.push(`${now()} ${(e as Error).message}`) } } } finally { setClock(null); events = [] }
}
let realNow = Date.now()
/** The moment the story of the day leads up to: now, or 7 pm when the last slots are nearly over. */
const storyEnd = () => { const t = new Date(realNow); t.setHours(19, 0, 0, 0); return Math.min(realNow, t.getTime()) }

function book(pid: number, svc: string, target: number, extra: { doctor?: string; reason?: string; priority?: boolean; by?: Me } = {}) {
  const consult = svc === 'OPD', doctorId = consult ? staff(extra.doctor ?? PEOPLE[pid - 1][8]).id : null, d = new Date(target), want = d.getHours() * 60 + d.getMinutes()
  const own = all(`SELECT time FROM bookings WHERE patient_id=? AND date=? AND status<>'cancelled'`, pid, dayOf(d)).map(b => b.time), free = T.slots(svc, dayOf(d), doctorId).filter(s => s.free && !own.includes(s.time)), off = (t: string) => Math.abs(Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) - want)
  const slot = free.sort((a, b) => off(a.time) - off(b.time))[0]; if (!slot) throw new Error(`No ${svc} slot for ${PEOPLE[pid - 1][0]}`)
  return T.book(pid, { serviceId: svc, doctorId, date: dayOf(d), time: slot.time, reason: extra.reason ?? (consult ? CARE[PEOPLE[pid - 1][7]].reason : ''), priority: extra.priority }, extra.by ?? (pid % 3 ? staff('reception') : patientMe(pid)))
}
function prescribe(pid: number, storeId: string, bookingId: number | null, items?: Item[]) {
  const c = CARE[PEOPLE[pid - 1][7]]
  return P.prescribe({ patientId: pid, storeId, bookingId, diagnosis: c.dx, advice: c.advice, items: (items ?? c.rx).map(([medicineId, dose, days, instructions, qty]) => ({ medicineId, dose, days, instructions, qty: qty ?? dose.split('-').reduce((n, x) => n + Number(x), 0) * days })) }, staff(PEOPLE[pid - 1][8]))
}

type Until = 'arrived' | 'called' | 'completed'
type Order = 'unpaid' | 'placed' | 'packing' | 'ready' | 'collected'
interface Visit { pid: number; svc: string; start: number; k?: number; until?: Until; order?: Order; store?: string; wrong?: string; stay?: string; late?: number; priority?: boolean; wait?: number; care?: number }
/** One patient's visit: booked, wristband linked, walked in, seen, medicines collected, gone home. k shortens every gap early in the day. */
function visit(v: Visit) {
  const { pid, svc, start, k = 1 } = v, at = (m: number) => start + m * k * MIN, rec = () => staff('reception'), zone = String(get('SELECT zone_id FROM services WHERE id=?', svc)!.zone_id)
  const isNew = get('SELECT created_at FROM patients WHERE id=?', pid)!.created_at >= new Date(start - 30 * MIN).toISOString()
  let id = 0, rx = 0, order = 0
  on(isNew ? at(-1) : start - DAY - (pid % 5) * 20 * MIN, () => { id = book(pid, svc, at(9 - (v.late ?? 0)), { priority: v.priority }) })
  on(at(0), () => { T.assignTag(pid, bandOf(pid), rec()); see(pid, 'RECEPTION') })
  let t = 5; if (v.wrong) { on(at(t), () => see(pid, v.wrong!)); t += 4 }
  on(at(t + 3), () => see(pid, zone)); t += 3
  const who = () => svc === 'OPD' ? staff(PEOPLE[pid - 1][8]) : staff('nurse')
  if (v.until === 'arrived') return
  t += v.wait ?? 11; on(at(t), () => T.moveQueue(id, 'called', who())); if (v.until === 'called') return
  t += v.care ?? 12
  const store = v.store ?? 'PC', ph = () => staff(PHARMACIST[store]), step = (s: string) => P.stepOrder(order, s, { token: get('SELECT token FROM orders WHERE id=?', order)!.token }, ph())
  if (v.order) on(at(t - 1), () => { rx = prescribe(pid, store, id) })
  on(at(t), () => T.moveQueue(id, 'completed', who()))
  if (v.order && v.order !== 'unpaid') {
    on(at(t + 3), () => { order = P.pay(rx, store, oneOf(['UPI', 'UPI', 'UPI', 'Card', 'Net banking']), patientMe(pid)).id })
    if (v.order !== 'placed') on(at(t + 6), () => step('pack'))
    if (v.order === 'ready' || v.order === 'collected') on(at(t + 11), () => step('ready'))
    if (v.order === 'collected') { on(at(t + 13), () => see(pid, PHARM_ZONE[store])); on(at(t + 15), () => step('handover')); t += 15 }
  }
  if (v.stay) return on(at(t + 5), () => see(pid, v.stay!))
  on(at(t + 5), () => see(pid, 'ENTRANCE')); on(at(t + 6), () => T.releaseTag(pid, rec()))
}

/** Everything that has already happened "today", ending just before the present moment. */
function today() {
  const n = storyEnd(), open = new Date(n); open.setHours(7, 30, 0, 0)
  const midnight = new Date(n); midnight.setHours(0, 1, 0, 0)
  // Early in the day the same story is told in less time, so nothing falls before opening.
  const k = Math.min(1, Math.max(25 * MIN, Math.min(n - open.getTime() > 0 ? n - open.getTime() : 25 * MIN, n - midnight.getTime())) / (285 * MIN)), ago = (m: number) => n - m * k * MIN
  const v = (pid: number, svc: string, start: number, x: Partial<Visit> = {}) => { if (!isIn(pid)) visit({ pid, svc, start: ago(start), k, ...x }) }
  on(ago(284), () => { for (const u of ['admin', 'reception', 'doctor', 'doctor2', 'doctor3', 'nurse', 'pharmacist', 'pharmacist1', 'pharmacist2']) { const m = staff(u); audit(m, 'Signed in', m.role) } })
  // finished and gone home
  v(19, 'OPD', 280, { order: 'collected' }); v(20, 'OPD', 272, { order: 'collected', store: 'P1', late: -12 }); v(23, 'OPD', 262, { order: 'collected', store: 'P2' }); v(24, 'CBC', 250); v(21, 'OPD', 236, { order: 'collected', late: 9 })
  v(27, 'XRAY', 224); v(28, 'OPD', 212, { order: 'collected', store: 'P1' }); v(33, 'LFT', 198, { wrong: 'RADIOLOGY' }); v(32, 'OPD', 184, { order: 'collected', store: 'P2', late: 14 }); v(29, 'OPD', 168, { order: 'collected' }); v(35, 'USG', 150); v(38, 'OPD', 132, { order: 'collected', store: 'P1' })
  // seen, waiting for medicines
  v(36, 'OPD', 74, { order: 'ready', stay: 'PHARM_C' }); v(31, 'OPD', 60, { order: 'packing', stay: 'CAFE' }); v(25, 'OPD', 47, { order: 'placed', stay: 'PHARM_C' })
  v(37, 'OPD', 64, { order: 'ready', store: 'P2', stay: 'PHARM_2' }); v(41, 'OPD', 50, { order: 'placed', store: 'P1', stay: 'PHARM_1' }); v(47, 'OPD', 92, { order: 'unpaid', stay: 'CAFE' })
  // in the departments now
  v(5, 'CHEMO', 118, { until: 'called' }); v(42, 'CHEMO', 66, { until: 'called' }); v(26, 'CHEMO', 28, { until: 'arrived' }); v(7, 'ADMIT', 55, { until: 'called' }); v(34, 'RT', 30, { until: 'called' }); v(44, 'RT', 17, { until: 'arrived' }); v(30, 'ENDO', 34, { until: 'called' })
  v(4, 'CT', 32, { until: 'called' }); v(43, 'XRAY', 15, { until: 'arrived' }); v(3, 'CBC', 16, { until: 'arrived' }); v(40, 'MARKER', 27, { until: 'called' }); v(45, 'KFT', 12, { until: 'arrived', wrong: undefined })
  v(2, 'OPD', 22, { until: 'arrived' }); v(22, 'OPD', 29, { until: 'called' }); v(46, 'OPD', 26, { until: 'called' }); v(39, 'OPD', 14, { until: 'arrived' }); v(48, 'OPD', 11, { until: 'arrived' })
  // still on their way: these are the ones to use live
  const later = (pid: number, svc: string, mins: number, x: { reason?: string; priority?: boolean } = {}) => on(n - DAY - pid * MIN, () => { book(pid, svc, n + mins * MIN, x) })
  later(1, 'OPD', 30, { reason: 'Nausea and tiredness after last session' }); later(1, 'CBC', 95); later(6, 'OPD', 50, { reason: 'New lump in neck' }); later(8, 'OPD', 60, { reason: 'Second opinion', priority: true }); later(9, 'OPD', 75)
  const arrive = (pid: number, m: number, ...then: [string, number][]) => { if (isIn(pid)) return; on(ago(m), () => { T.assignTag(pid, bandOf(pid), staff('reception')); see(pid, 'RECEPTION') }); for (const [z, a] of then) on(ago(a), () => see(pid, z)) }
  arrive(1, 6); arrive(6, 33, ['IPD', 26], ['HELP', 20]); arrive(8, 44, ['BLOOD', 39], ['CAFE', 34])
  on(ago(160), () => P.requestTransfer({ medicineId: 8, from: 'PC', to: 'P2', qty: 200, note: 'For weekend daycare' }, staff('pharmacist2')))
  on(ago(120), () => { const t = get(`SELECT id FROM transfers WHERE medicine_id=8 AND status='requested' ORDER BY id DESC`)!; P.stepTransfer(t.id, 'send', staff('pharmacist')) })
  on(ago(38), () => { if (!get(`SELECT 1 x FROM transfers WHERE medicine_id=2 AND status='requested'`)) P.requestTransfer({ medicineId: 2, from: 'PC', to: 'P1', qty: 500, note: 'Running low' }, staff('pharmacist1')) })
}

function upcoming(from: number, to: number) {
  const pool = PEOPLE.map((_, i) => i + 1).filter(p => (p < 10 && p > 1) || p > 18)
  for (let d = from; d <= to; d++) {
    const day = new Date(realNow); day.setDate(day.getDate() + d); if (day.getDay() === 0) continue
    for (let i = 0; i < 6; i++) { const pid = pool[(d * 6 + i * 5) % pool.length], t = new Date(day); t.setHours(9 + i, i % 2 * 30, 0, 0); const svc = i % 2 ? oneOf(['CBC', 'CT', 'CHEMO', 'RT', 'USG', 'MRI']) : 'OPD'; on(realNow - 20 * HOUR + i * MIN, () => { book(pid, svc, t.getTime()) }) }
  }
}

function history() {
  const pool = PEOPLE.map((_, i) => i + 1).filter(p => p > 18 && p < NEW_TODAY)
  let next = 0
  const clockOn = (d: number, h: number, m = 0) => { const x = new Date(realNow); x.setDate(x.getDate() - d); x.setHours(h, m, 0, 0); return x.getTime() }
  for (let d = 14; d >= 1; d--) {
    if (new Date(clockOn(d, 12)).getDay() === 0) continue
    const count = 8 + Math.floor(rnd() * 4)
    for (let i = 0; i < count; i++) {
      const pid = pool[next++ % pool.length], consult = rnd() < 0.62, svc = consult ? 'OPD' : oneOf(['CBC', 'LFT', 'KFT', 'CT', 'XRAY', 'CHEMO', 'RT', 'ENDO', 'USG'])
      const zone = get('SELECT zone_id z FROM services WHERE id=?', svc)!.z
      visit({ pid, svc, start: clockOn(d, 8, 25 + i * 41 + Math.floor(rnd() * 9)), late: Math.floor(rnd() * 26) - 13, wait: 6 + Math.floor(rnd() * 14), care: svc === 'CHEMO' ? 55 : 8 + Math.floor(rnd() * 10), order: consult ? 'collected' : undefined, store: oneOf(['PC', 'PC', 'P1', 'P2']), wrong: rnd() < 0.1 ? oneOf(['IPD', 'BLOOD', 'RADIATION'].filter(z => z !== zone)) : undefined })
    }
  }
  const workday = (d: number) => new Date(clockOn(d, 12)).getDay() === 0 ? d + 1 : d
  visit({ pid: 1, svc: 'OPD', start: clockOn(workday(12), 15, 10), order: 'collected' }); visit({ pid: 1, svc: 'CHEMO', start: clockOn(workday(5), 15, 0), care: 60 })
  visit({ pid: 2, svc: 'OPD', start: clockOn(workday(9), 15, 20), order: 'collected' }); visit({ pid: 5, svc: 'CHEMO', start: clockOn(workday(7), 15, 30), care: 60 })
  on(clockOn(2, 17, 20), () => prescribe(1, 'PC', null, [[1, '1-0-1', 5, 'Before food'], [9, '1-0-0', 10, 'Before breakfast'], [2, '1-1-1', 4, 'After food']]))
  on(clockOn(1, 17, 40), () => prescribe(5, 'PC', null))

  const move = (d: number, med: number, from: string, to: string, qty: number, note: string, done: boolean) => {
    let id = 0
    on(clockOn(d, 10, 5), () => { P.requestTransfer({ medicineId: med, from, to, qty, note }, staff(PHARMACIST[to])); id = get('SELECT MAX(id) n FROM transfers')!.n })
    on(clockOn(d, 10, 45), () => P.stepTransfer(id, done ? 'send' : 'reject', staff(PHARMACIST[from]))); if (done) on(clockOn(d, 12, 10), () => P.stepTransfer(id, 'receive', staff(PHARMACIST[to])))
  }
  move(11, 1, 'PC', 'P1', 100, 'Weekly top-up', true); move(8, 9, 'PC', 'P2', 150, 'Weekly top-up', true); move(5, 11, 'P1', 'P2', 100, 'Running low', false); move(3, 13, 'PC', 'P2', 120, 'More blood clinic patients', true)
  const supply = (d: number, med: number, qty: number) => on(clockOn(d, 9, 15), () => { const b = get(`SELECT * FROM batches WHERE medicine_id=? AND store_id='PC' ORDER BY expiry DESC`, med)!; P.receive({ medicineId: med, storeId: 'PC', batchNo: b.batch_no, expiry: b.expiry, qty }, staff('pharmacist')) })
  supply(10, 2, 1000); supply(4, 9, 800)

  for (const [bed, pid, diagnosis, support, note] of ICU) {
    const t0 = realNow - (bed * 5 + 9) * HOUR, doctor = bed % 2 ? 'doctor4' : 'doctor', me = staff(doctor)
    on(t0 - 5 * MIN, () => T.assignTag(pid, bandOf(pid), staff('reception'))); on(t0, () => { I.admit(bed, { patientId: pid, doctorId: me.id, diagnosis, support }, me); see(pid, 'ICU') })
    on(realNow - (90 + bed * 7) * MIN, () => I.note(bed, note, me)); on(realNow - (35 + bed * 2) * MIN, () => I.note(bed, NURSE_NOTES[bed % 3], staff('nurse')))
    for (let i = 12; i > 0; i--) on(realNow - i * 5 * MIN, () => { I.chart(pid, { hr: 78 + (pid * i) % 14, spo2: 95 + (pid + i) % 4, sys: 116 + (pid * i) % 16, dia: 72 + (i % 7), rr: 16 + (i + pid) % 5, temp: 36.7 + (i % 5) / 10 }) })
  }
  const alert = (bed: number, pid: number, hours: number, vital: string, value: number, message: string, level: string) => on(realNow - hours * HOUR, () => { const t = (m: number) => new Date(ms() + m * MIN).toISOString(); run('INSERT INTO icu_alerts(bed,patient_id,vital,value,message,level,at,ack_by,ack_at,cleared_at) VALUES(?,?,?,?,?,?,?,?,?,?)', bed, pid, vital, value, message, level, now(), staff('nurse').name, t(1), t(9)) })
  alert(6, 10, 7, 'spo2', 90, 'Oxygen (SpO2) 90 % is below the limit of 92', 'caution'); alert(1, 11, 5, 'temp', 38.8, 'Temperature 38.8 °C is above the limit of 38.5', 'caution'); alert(2, 12, 3.5, 'sys', 82, 'Systolic pressure 82 mmHg is below the limit of 90', 'critical')
}

/** Stock levels the presentation should start from: [central, satellite 1, satellite 2] for each medicine. */
const SPARE = 5000
function openStock(levels: number[][], names: string[], stores: string[]) {
  setClock(realNow - 30 * DAY)
  levels.forEach((row, i) => row.forEach((q, s) => {
    if (!q) return
    const near = names[i] === 'Cisplatin' ? 48 : names[i] === 'Filgrastim' ? 80 : 260 + i * 17, first = q > 100 ? Math.round(q * 0.35) : q
    ;[[first + SPARE, near], [q - first, near + 210]].forEach(([n, days], j) => { if (n) {
      const no = `${names[i].slice(0, 2).toUpperCase()}${24 + j}${String(100 + i * 7 + j)}`
      run('INSERT INTO batches(medicine_id,store_id,batch_no,expiry,qty) VALUES(?,?,?,?,?)', i + 1, stores[s], no, addDays(days, new Date(realNow)), n)
      run(`INSERT INTO ledger(at,medicine_id,store_id,batch_no,change,kind,ref,actor) VALUES(?,?,?,?,?,'opening','','System')`, now(), i + 1, stores[s], no, n)
    } })
  }))
  setClock(null)
}
/** Takes the spare opening stock back out, so today's shelves show the planned levels and the ledger still adds up. */
function settleStock(levels: number[][], stores: string[]) {
  levels.forEach((row, i) => row.forEach((q, s) => {
    if (!q) return
    const extra = Number(get('SELECT SUM(qty) n FROM batches WHERE medicine_id=? AND store_id=?', i + 1, stores[s])!.n) - q, b = get('SELECT * FROM batches WHERE medicine_id=? AND store_id=? ORDER BY expiry LIMIT 1', i + 1, stores[s])!
    run('UPDATE batches SET qty=qty-? WHERE id=?', extra, b.id); run(`UPDATE ledger SET change=change-? WHERE kind='opening' AND medicine_id=? AND store_id=? AND batch_no=?`, extra, i + 1, stores[s], b.batch_no)
  }))
}

const stamp = () => Number(dayOf().replaceAll('-', '')), builtFor = () => Number(get('PRAGMA user_version')!.user_version)
const finish = () => { run('UPDATE notices SET read_at=created_at WHERE read_at IS NULL'); db.exec(`PRAGMA user_version = ${stamp()}`); if (problems.length) console.warn(`Sample data: ${problems.length} steps skipped. First: ${problems[0]}`) }

export function firstDay(pin: string, meds: { names: string[]; levels: number[][] }, stores: string[]) {
  realNow = Date.now(); state = 20261; problems.length = 0
  quiet(() => {
    PEOPLE.forEach((p, i) => {
      const fresh = i + 1 >= NEW_TODAY, uhid = `NSE-${10001 + i}`; setClock(fresh ? storyEnd() - (4 - (i + 1 - NEW_TODAY)) * MIN - 15 * MIN : realNow - (200 - i * 4) * DAY)
      run(`INSERT INTO patients(uhid,name,dob,sex,phone,blood_group,address,emergency_name,emergency_phone,allergies,pin,source,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,'demo',?)`,
        uhid, p[0], p[1], p[2], `90000${10001 + i}`, p[3], p[6], 'Family contact', `90000${20001 + i}`, p[4], pin, now())
    })
    setClock(null); openStock(meds.levels, meds.names, stores)
    history(); upcoming(1, 6); today(); play(); settleStock(meds.levels, stores); finish()
  })
}
/** If the app stays on overnight, the next working day gets its own visits. Anything the presenter added is kept. */
export function nextDay() {
  if (builtFor() === stamp() || new Date().getHours() < 8) return
  realNow = Date.now(); state = stamp() % 2147483647; problems.length = 0
  quiet(() => {
    const day = dayOf()
    for (const t of all(`SELECT t.patient_id id FROM tags t JOIN patients p ON p.id=t.patient_id WHERE t.released_at IS NULL AND p.source='demo' AND p.id NOT IN(SELECT patient_id FROM icu_beds WHERE patient_id IS NOT NULL)`)) T.releaseTag(t.id, staff('reception'))
    run(`UPDATE bookings SET status='completed', completed_at=? WHERE date<? AND status IN('arrived','called')`, now(), day)
    run(`UPDATE bookings SET status='cancelled' WHERE date=? AND status='booked' AND patient_id IN(SELECT id FROM patients WHERE source='demo')`, day)
    today(); upcoming(6, 6); play(); finish()
  })
}
