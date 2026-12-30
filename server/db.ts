import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import path from 'node:path'

const file = process.env.DB_FILE ?? path.join(import.meta.dirname, '..', 'data', 'hospital.db')
if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true })
export const db = new DatabaseSync(file)
db.exec(`
PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 4000;
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN('admin','reception','doctor','nurse','pharmacist','staff')),
  password TEXT NOT NULL, department TEXT, specialty TEXT, room TEXT, store_id TEXT, active INTEGER NOT NULL DEFAULT 1, modules TEXT, title TEXT);
CREATE TABLE IF NOT EXISTS patients(
  id INTEGER PRIMARY KEY, uhid TEXT UNIQUE NOT NULL, name TEXT NOT NULL, dob TEXT NOT NULL, sex TEXT NOT NULL, phone TEXT NOT NULL,
  blood_group TEXT, address TEXT, emergency_name TEXT, emergency_phone TEXT, allergies TEXT, pin TEXT NOT NULL,
  source TEXT NOT NULL, created_at TEXT NOT NULL, current_zone TEXT, zone_since TEXT);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER, patient_id INTEGER, expires_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tags(
  id INTEGER PRIMARY KEY, code TEXT NOT NULL, patient_id INTEGER NOT NULL REFERENCES patients(id), assigned_by TEXT NOT NULL, assigned_at TEXT NOT NULL, released_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_code ON tags(code) WHERE released_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS one_active_patient ON tags(patient_id) WHERE released_at IS NULL;
CREATE TABLE IF NOT EXISTS services(id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, zone_id TEXT NOT NULL, price INTEGER NOT NULL, minutes INTEGER NOT NULL, prep TEXT);
CREATE TABLE IF NOT EXISTS bookings(
  id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL REFERENCES patients(id), service_id TEXT NOT NULL REFERENCES services(id), doctor_id INTEGER REFERENCES users(id),
  zone_id TEXT NOT NULL, date TEXT NOT NULL, time TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'booked' CHECK(status IN('booked','arrived','called','completed','cancelled')),
  token TEXT, priority INTEGER NOT NULL DEFAULT 0, arrived_at TEXT, called_at TEXT, completed_at TEXT, reason TEXT, created_at TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS one_doctor_slot ON bookings(doctor_id,date,time) WHERE doctor_id IS NOT NULL AND status<>'cancelled';
CREATE INDEX IF NOT EXISTS bookings_day ON bookings(date,zone_id);
CREATE TABLE IF NOT EXISTS movements(
  id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL REFERENCES patients(id), tag_code TEXT NOT NULL, zone_id TEXT NOT NULL, reader TEXT NOT NULL,
  entered_at TEXT NOT NULL, left_at TEXT, result TEXT NOT NULL, booking_id INTEGER, expected_zone TEXT, note TEXT);
CREATE INDEX IF NOT EXISTS movements_patient ON movements(patient_id,id);
CREATE TABLE IF NOT EXISTS notices(
  id INTEGER PRIMARY KEY, patient_id INTEGER, role TEXT, level TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL, read_at TEXT);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, at TEXT NOT NULL, actor TEXT NOT NULL, role TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS stores(id TEXT PRIMARY KEY, name TEXT NOT NULL, zone_id TEXT NOT NULL, prefix TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS medicines(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, strength TEXT NOT NULL, form TEXT NOT NULL, unit TEXT NOT NULL, barcode TEXT UNIQUE NOT NULL, price_paise INTEGER NOT NULL, reorder_level INTEGER NOT NULL, high_alert INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS batches(
  id INTEGER PRIMARY KEY, medicine_id INTEGER NOT NULL REFERENCES medicines(id), store_id TEXT NOT NULL REFERENCES stores(id), batch_no TEXT NOT NULL, expiry TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK(qty>=0), reserved INTEGER NOT NULL DEFAULT 0 CHECK(reserved>=0 AND reserved<=qty), UNIQUE(medicine_id,store_id,batch_no));
CREATE TABLE IF NOT EXISTS ledger(
  id INTEGER PRIMARY KEY, at TEXT NOT NULL, medicine_id INTEGER NOT NULL, store_id TEXT NOT NULL, batch_no TEXT NOT NULL, change INTEGER NOT NULL, kind TEXT NOT NULL, ref TEXT, actor TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS transfers(
  id INTEGER PRIMARY KEY, medicine_id INTEGER NOT NULL REFERENCES medicines(id), from_store TEXT NOT NULL REFERENCES stores(id), to_store TEXT NOT NULL REFERENCES stores(id), qty INTEGER NOT NULL CHECK(qty>0),
  status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN('requested','in_transit','received','rejected')), note TEXT, requested_by TEXT NOT NULL, requested_at TEXT NOT NULL, sent_by TEXT, sent_at TEXT, received_by TEXT, received_at TEXT, batches TEXT, CHECK(from_store<>to_store));
CREATE TABLE IF NOT EXISTS prescriptions(
  id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL REFERENCES patients(id), doctor_id INTEGER NOT NULL REFERENCES users(id), booking_id INTEGER, store_id TEXT NOT NULL REFERENCES stores(id),
  diagnosis TEXT NOT NULL, advice TEXT, status TEXT NOT NULL DEFAULT 'unpaid' CHECK(status IN('unpaid','ordered','collected')), created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS rx_items(
  id INTEGER PRIMARY KEY, prescription_id INTEGER NOT NULL REFERENCES prescriptions(id), medicine_id INTEGER NOT NULL REFERENCES medicines(id), qty INTEGER NOT NULL CHECK(qty>0), dose TEXT NOT NULL, days INTEGER NOT NULL, instructions TEXT);
CREATE TABLE IF NOT EXISTS orders(
  id INTEGER PRIMARY KEY, prescription_id INTEGER NOT NULL REFERENCES prescriptions(id), patient_id INTEGER NOT NULL REFERENCES patients(id), store_id TEXT NOT NULL REFERENCES stores(id), token TEXT NOT NULL,
  amount_paise INTEGER NOT NULL, method TEXT NOT NULL, payment_ref TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'placed' CHECK(status IN('placed','packing','ready','collected','cancelled')),
  paid_at TEXT NOT NULL, packing_at TEXT, ready_at TEXT, collected_at TEXT, cancelled_at TEXT, cancel_reason TEXT, handled_by TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS one_live_token ON orders(token) WHERE status IN('placed','packing','ready');
CREATE UNIQUE INDEX IF NOT EXISTS one_live_order ON orders(prescription_id) WHERE status<>'cancelled';
CREATE TABLE IF NOT EXISTS allocations(order_id INTEGER NOT NULL REFERENCES orders(id), batch_id INTEGER NOT NULL REFERENCES batches(id), medicine_id INTEGER NOT NULL, qty INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS icu_beds(
  bed INTEGER PRIMARY KEY, patient_id INTEGER UNIQUE REFERENCES patients(id), doctor_id INTEGER REFERENCES users(id), diagnosis TEXT, support TEXT, admitted_at TEXT, camera_paused INTEGER NOT NULL DEFAULT 0, limits TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS icu_notes(id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL, author TEXT NOT NULL, role TEXT NOT NULL, text TEXT NOT NULL, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS icu_alerts(id INTEGER PRIMARY KEY, bed INTEGER NOT NULL, patient_id INTEGER NOT NULL, vital TEXT NOT NULL, value REAL NOT NULL, message TEXT NOT NULL, level TEXT NOT NULL, at TEXT NOT NULL, ack_by TEXT, ack_at TEXT, cleared_at TEXT);
CREATE TABLE IF NOT EXISTS icu_vitals(id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL, at TEXT NOT NULL, hr INTEGER, spo2 INTEGER, sys INTEGER, dia INTEGER, rr INTEGER, temp REAL);
CREATE INDEX IF NOT EXISTS icu_vitals_patient ON icu_vitals(patient_id,id);
`)

// Columns added after the first version.
const has = (t: string, c: string) => db.prepare(`SELECT 1 x FROM pragma_table_info('${t}') WHERE name=?`).get(c)
if (!has('users', 'modules')) db.exec('ALTER TABLE users ADD COLUMN modules TEXT') // empty means the standard set for the role
if (!has('users', 'title')) {
  // The role rule is part of the table, so the table is rebuilt once with the wider rule. All rows keep their ids.
  db.exec('PRAGMA foreign_keys=OFF; BEGIN')
  try {
    db.exec(`CREATE TABLE users_new(
      id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN('admin','reception','doctor','nurse','pharmacist','staff')),
      password TEXT NOT NULL, department TEXT, specialty TEXT, room TEXT, store_id TEXT, active INTEGER NOT NULL DEFAULT 1, modules TEXT, title TEXT);
      INSERT INTO users_new(id,username,name,role,password,department,specialty,room,store_id,active,modules) SELECT id,username,name,role,password,department,specialty,room,store_id,active,modules FROM users;
      DROP TABLE users; ALTER TABLE users_new RENAME TO users;`)
    if (db.prepare('PRAGMA foreign_key_check').all().length) throw new Error('Could not upgrade the users table.')
    db.exec('COMMIT')
  } catch (e) { db.exec('ROLLBACK'); throw e } finally { db.exec('PRAGMA foreign_keys=ON') }
}
if (!has('notices', 'module')) db.exec("ALTER TABLE notices ADD COLUMN module TEXT; UPDATE notices SET module=CASE WHEN title LIKE 'ICU%' THEN 'icu' ELSE 'tracking' END WHERE role IS NOT NULL")

export type Row = Record<string, any>
const cache = new Map<string, ReturnType<typeof db.prepare>>()
const prep = (sql: string) => { let s = cache.get(sql); if (!s) cache.set(sql, s = db.prepare(sql)); return s }
export const all = (sql: string, ...a: SQLInputValue[]) => prep(sql).all(...a) as Row[]
export const get = (sql: string, ...a: SQLInputValue[]) => prep(sql).get(...a) as Row | undefined
export const run = (sql: string, ...a: SQLInputValue[]) => { const r = prep(sql).run(...a); return { id: Number(r.lastInsertRowid), changes: Number(r.changes) } }

let depth = 0
/** Runs fn atomically. Nested calls join the outer transaction. */
export function tx<T>(fn: () => T): T {
  if (depth) return fn()
  db.exec('BEGIN IMMEDIATE'); depth++
  try { const r = fn(); db.exec('COMMIT'); return r } catch (e) { db.exec('ROLLBACK'); throw e } finally { depth-- }
}
let clock: number | null = null
/** Only the sample data builder sets the clock back; null returns to real time. */
export const setClock = (at: number | null) => { clock = at }
export const ms = () => clock ?? Date.now()
export const now = () => new Date(ms()).toISOString()
export function dayOf(d = new Date(ms())) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
export const dayStart = (day = dayOf()) => new Date(`${day}T00:00:00`).toISOString()
export function addDays(n: number, from = new Date(ms())) { const d = new Date(from); d.setDate(d.getDate() + n); return dayOf(d) }

export class Problem extends Error { status: number; constructor(message: string, status = 400) { super(message); this.status = status } }
export const fail = (message: string, status = 400): never => { throw new Problem(message, status) }
export const audit = (who: { name: string; role: string; title?: string | null }, action: string, detail: string) => run('INSERT INTO audit(at,actor,role,action,detail) VALUES(?,?,?,?,?)', now(), who.name, who.title || who.role, action, detail)
