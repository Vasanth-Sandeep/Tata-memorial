import { all, db, get, run, tx } from './db.ts'
import { hash } from './auth.ts'
import { DEFAULT_LIMITS, forgetSims } from './icu.ts'
import { publish } from './live.ts'
import { setActivity } from './tracking.ts'
import { firstDay, nextDay } from './demo.ts'

export const DEMO = process.env.DEMO !== 'off'
/** Sample accounts only. They exist only in demo mode; set DEMO=off before any real use. */
export const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? 'Actrec@2026'
export const DEMO_PIN = '246810'
/** One-click logins on the sign-in page. Only these accounts, and only in demo mode. */
export const SHORTCUTS = [
  { id: 'NSE-10001', label: 'Patient' }, { id: 'NSE-10010', label: 'ICU patient' },
  { id: 'admin', label: 'Admin' }, { id: 'reception', label: 'Reception' }, { id: 'doctor', label: 'Doctor' }, { id: 'nurse', label: 'Nurse' },
  { id: 'pharmacist', label: 'Pharmacy' }, { id: 'pharmacist1', label: 'Satellite 1' }, { id: 'pharmacist2', label: 'Satellite 2' },
]

const SERVICES: [string, string, string, string, number, number, string | null][] = [
  ['OPD', 'Doctor consultation', 'consult', 'OPD', 500, 12, 'Bring earlier reports and your current medicines.'],
  ['CBC', 'Complete blood count (CBC)', 'test', 'LAB', 250, 6, null],
  ['LFT', 'Liver function test', 'test', 'LAB', 450, 6, 'Do not eat for 8 hours before the test. Water is fine.'],
  ['KFT', 'Kidney function test', 'test', 'LAB', 450, 6, null],
  ['MARKER', 'Tumour marker panel', 'test', 'LAB', 1800, 8, null],
  ['XRAY', 'Chest X-ray', 'test', 'RADIOLOGY', 350, 10, 'Remove metal jewellery before the scan.'],
  ['USG', 'Ultrasound abdomen', 'test', 'RADIOLOGY', 900, 20, 'Do not eat for 6 hours before the scan.'],
  ['CT', 'CT scan', 'test', 'RADIOLOGY', 3500, 25, 'Tell the staff about any contrast allergy or kidney problem.'],
  ['MRI', 'MRI scan', 'test', 'RADIOLOGY', 6000, 35, 'Tell the staff if you have a pacemaker or metal implant.'],
  ['CHEMO', 'Daycare chemotherapy session', 'treatment', 'DAYCARE', 4000, 60, 'Eat a light meal and bring someone with you.'],
  ['RT', 'Radiation therapy session', 'treatment', 'RADIATION', 5000, 20, null],
  ['ENDO', 'Endoscopy', 'treatment', 'PROCEDURE', 2800, 30, 'Do not eat or drink for 8 hours before the procedure.'],
  ['ADMIT', 'Inpatient admission', 'admission', 'IPD', 1500, 20, 'Bring your ID, insurance papers and personal items.'],
]
const STORES = [['PC', 'Central pharmacy', 'PHARM_C', 'C'], ['P1', 'Satellite pharmacy 1', 'PHARM_1', 'A'], ['P2', 'Satellite pharmacy 2', 'PHARM_2', 'B']]
// name, strength, form, unit, price in paise, reorder level, high alert, stock [central, satellite 1, satellite 2]. Prices are samples.
const MEDS: [string, string, string, string, number, number, number, number[]][] = [
  ['Ondansetron', '4 mg', 'Tablet', 'tablet', 520, 150, 0, [2400, 320, 180]],
  ['Paracetamol', '500 mg', 'Tablet', 'tablet', 110, 200, 0, [8000, 150, 900]],
  ['Cisplatin', '50 mg', 'Injection', 'vial', 38500, 10, 1, [60, 0, 12]],
  ['Filgrastim', '300 mcg', 'Injection', 'syringe', 124000, 5, 1, [0, 4, 0]],
  ['Capecitabine', '500 mg', 'Tablet', 'tablet', 9800, 100, 1, [1200, 240, 140]],
  ['Tamoxifen', '20 mg', 'Tablet', 'tablet', 640, 100, 0, [1800, 260, 310]],
  ['Letrozole', '2.5 mg', 'Tablet', 'tablet', 1450, 80, 0, [960, 120, 210]],
  ['Dexamethasone', '4 mg', 'Tablet', 'tablet', 95, 120, 0, [3100, 420, 260]],
  ['Pantoprazole', '40 mg', 'Tablet', 'tablet', 780, 150, 0, [4200, 560, 480]],
  ['Morphine', '10 mg', 'Tablet', 'tablet', 420, 60, 1, [600, 0, 90]],
  ['Amoxicillin + clavulanate', '625 mg', 'Tablet', 'tablet', 2050, 100, 0, [1500, 210, 60]],
  ['Metoclopramide', '10 mg', 'Tablet', 'tablet', 140, 100, 0, [2100, 330, 150]],
  ['Folic acid', '5 mg', 'Tablet', 'tablet', 160, 100, 0, [2600, 280, 400]],
  ['Lactulose', '200 ml', 'Syrup', 'bottle', 21500, 20, 0, [140, 24, 35]],
]
const STAFF: [string, string, string, string | null, string | null, string | null][] = [
  ['admin', 'Vikram Desai', 'admin', null, null, null],
  ['reception', 'Pooja Nair', 'reception', null, null, null],
  ['doctor', 'Dr. Meera Joshi', 'doctor', 'Medical oncology', 'Room 3', null],
  ['doctor2', 'Dr. Arjun Rao', 'doctor', 'Surgical oncology', 'Room 5', null],
  ['doctor3', 'Dr. Farah Sheikh', 'doctor', 'Haematology', 'Room 2', null],
  ['doctor4', 'Dr. Nikhil Bose', 'doctor', 'Critical care', 'Room 7', null],
  ['nurse', 'Sister Anjali Thomas', 'nurse', null, null, null],
  ['pharmacist', 'Rohan Patil', 'pharmacist', null, null, 'PC'],
  ['pharmacist1', 'Sneha Kamat', 'pharmacist', null, null, 'P1'],
  ['pharmacist2', 'Imran Qureshi', 'pharmacist', null, null, 'P2'],
]
export function seed() {
  if (!get('SELECT 1 x FROM services')) tx(() => {
    for (const s of SERVICES) run('INSERT INTO services VALUES(?,?,?,?,?,?,?)', ...s)
    for (const s of STORES) run('INSERT INTO stores VALUES(?,?,?,?)', ...s)
    MEDS.forEach((m, i) => run('INSERT INTO medicines(name,strength,form,unit,barcode,price_paise,reorder_level,high_alert) VALUES(?,?,?,?,?,?,?,?)', ...(m.slice(0, 4) as string[]), `8901234${String(1001 + i)}`, m[4], m[5], m[6]))
    for (let b = 1; b <= 16; b++) run('INSERT INTO icu_beds(bed,limits) VALUES(?,?)', b, JSON.stringify(DEFAULT_LIMITS))
  })
  if (!get('SELECT 1 x FROM users')) {
    if (!DEMO) {
      const pw = process.env.ADMIN_PASSWORD
      if (!pw || pw.length < 10) throw new Error('First start with DEMO=off needs ADMIN_PASSWORD (at least 10 characters).')
      run('INSERT INTO users(username,name,role,password) VALUES(?,?,?,?)', 'admin', 'Administrator', 'admin', hash(pw)); return
    }
    return tx(() => {
      const pw = hash(DEMO_PASSWORD)
      for (const [u, n, r, spec, room, st] of STAFF) run('INSERT INTO users(username,name,role,password,specialty,room,store_id) VALUES(?,?,?,?,?,?,?)', u, n, r, pw, spec, room, st)
      firstDay(hash(DEMO_PIN), { names: MEDS.map(m => m[0]), levels: MEDS.map(m => m[7]) }, STORES.map(x => x[0]))
    })
  }
  if (DEMO) tx(nextDay)
}


/** Puts the presentation back to its starting point. Staff logins, their modules and open sessions are kept. */
export function restart() {
  setActivity(false)
  tx(() => {
    const keep = all(`SELECT s.token, s.expires_at, u.username, p.uhid FROM sessions s LEFT JOIN users u ON u.id=s.user_id LEFT JOIN patients p ON p.id=s.patient_id AND p.source='demo'`)
    const staff = all('SELECT * FROM users')
    for (const t of ['sessions', 'allocations', 'orders', 'rx_items', 'prescriptions', 'transfers', 'ledger', 'batches', 'icu_vitals', 'icu_alerts', 'icu_notes', 'icu_beds', 'movements', 'bookings', 'tags', 'notices', 'audit', 'patients', 'users', 'medicines', 'stores', 'services']) db.exec(`DELETE FROM ${t}`)
    seed()
    for (const u of staff) {
      if (get('SELECT 1 x FROM users WHERE username=?', u.username)) run('UPDATE users SET password=?, active=?, modules=?, store_id=? WHERE username=?', u.password, u.active, u.modules, u.store_id, u.username)
      else run('INSERT INTO users(username,name,role,password,specialty,room,store_id,active,modules,title) VALUES(?,?,?,?,?,?,?,?,?,?)', u.username, u.name, u.role, u.password, u.specialty, u.room, u.store_id, u.active, u.modules, u.title)
    }
    for (const k of keep) { const u = k.username && get('SELECT id FROM users WHERE username=?', k.username)?.id, p = k.uhid && get('SELECT id FROM patients WHERE uhid=?', k.uhid)?.id; if (u || p) run('INSERT INTO sessions VALUES(?,?,?,?)', k.token, u || null, p || null, k.expires_at) }
  })
  forgetSims()
  for (const topic of ['tracking', 'bookings', 'pharmacy', 'icu', 'notices'] as const) for (const p of all('SELECT id FROM patients')) publish(topic, { patientId: p.id })
}
