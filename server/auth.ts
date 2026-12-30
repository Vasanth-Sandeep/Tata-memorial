import { randomBytes, randomInt, scryptSync, timingSafeEqual, createHash } from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'
import { all, audit, fail, get, now, run } from './db.ts'
import { STANDARD, tidy, type StaffRole } from '../shared/modules.ts'

export type Role = 'admin' | 'reception' | 'doctor' | 'nurse' | 'pharmacist' | 'staff' | 'patient'
export interface Me { id: number; name: string; role: Role; storeId?: string | null; uhid?: string; room?: string | null; specialty?: string | null; modules?: string[]; title?: string | null }
declare global { namespace Express { interface Request { me: Me; sid: string } } }

export function hash(secret: string) { const salt = randomBytes(16).toString('hex'); return `${salt}:${scryptSync(secret, salt, 32).toString('hex')}` }
export function matches(secret: string, stored: string) { const [salt, h] = stored.split(':'); return timingSafeEqual(scryptSync(secret, salt, 32), Buffer.from(h, 'hex')) }
export const newPin = () => String(randomInt(100000, 1000000))
const digest = (t: string) => createHash('sha256').update(t).digest('hex')
const DUMMY = hash('no-such-account')

const attempts = new Map<string, { n: number; until: number }>()
function throttle(key: string) {
  const a = attempts.get(key)
  if (a && a.until > Date.now() && a.n >= 6) fail('Too many wrong attempts. Please wait 5 minutes and try again.', 429)
}
function miss(key: string): never {
  const a = attempts.get(key); const n = a && a.until > Date.now() ? a.n + 1 : 1
  attempts.set(key, { n, until: Date.now() + 5 * 60_000 })
  return fail('Those details do not match our records. Please check and try again.', 401)
}
/** The modules a staff login can open right now. */
export const modulesOf = (u: { role: StaffRole; modules: string | null }) => tidy(u.modules ? JSON.parse(u.modules) : STANDARD[u.role])
const staffMe = (u: any): Me => ({ modules: modulesOf(u), title: u.title, id: u.id, name: u.name, role: u.role, storeId: u.store_id, room: u.room, specialty: u.specialty })
const patientMe = (p: any): Me => ({ id: p.id, name: p.name, role: 'patient', uhid: p.uhid })

export function openSession(me: Me) {
  const token = randomBytes(32).toString('base64url')
  run('DELETE FROM sessions WHERE expires_at<?', now())
  run('INSERT INTO sessions VALUES(?,?,?,?)', digest(token), me.role === 'patient' ? null : me.id, me.role === 'patient' ? me.id : null, new Date(Date.now() + 12 * 3600_000).toISOString())
  audit(me, 'Signed in', me.role === 'patient' ? me.uhid! : me.title || me.role)
  return { token, me }
}
export function login(kind: string, name: string, secret: string) {
  const key = `${kind}:${name.toLowerCase()}`
  throttle(key)
  if (kind === 'patient') {
    const found = all('SELECT * FROM patients WHERE upper(uhid)=upper(?) OR phone=?', name, name)
    if (!found.length) matches(secret, DUMMY)
    const p = found.find(x => matches(secret, x.pin)) ?? miss(key)
    attempts.delete(key); return openSession(patientMe(p))
  }
  const u = get('SELECT * FROM users WHERE lower(username)=lower(?) AND active=1', name)
  if (!matches(secret, u?.password ?? DUMMY) || !u) miss(key)
  attempts.delete(key); return openSession(staffMe(u))
}
/** Opens a sample account without a password. The caller must check demo mode and the shortcut list. */
export function demoSession(name: string) {
  const p = get("SELECT * FROM patients WHERE uhid=? AND source='demo'", name); if (p) return openSession(patientMe(p))
  return openSession(staffMe(get('SELECT * FROM users WHERE username=? AND active=1', name) ?? fail('This demo login is not available.', 404)))
}
export function whoIs(token: string | undefined): Me | null {
  if (!token) return null
  const s = get('SELECT * FROM sessions WHERE token=? AND expires_at>?', digest(token), now()); if (!s) return null
  if (s.patient_id) { const p = get('SELECT * FROM patients WHERE id=?', s.patient_id); return p ? patientMe(p) : null }
  const u = get('SELECT * FROM users WHERE id=? AND active=1', s.user_id); return u ? staffMe(u) : null
}
export const endSession = (token: string) => run('DELETE FROM sessions WHERE token=?', digest(token))
export const bearer = (req: Request) => req.headers.authorization?.replace(/^Bearer /, '')
export function signedIn(req: Request, _res: Response, next: NextFunction) {
  const t = bearer(req), me = whoIs(t); if (!me) fail('Please sign in again.', 401)
  req.me = me!; req.sid = t!; next()
}
/** Lets staff in when their login includes at least one of these modules. */
export const can = (...modules: string[]) => (req: Request, _res: Response, next: NextFunction) => { if (!modules.some(m => req.me.modules?.includes(m))) fail('Your login does not include this module. Ask the administrator.', 403); next() }
export const only = (...roles: Role[]) => (req: Request, _res: Response, next: NextFunction) => { if (!roles.includes(req.me.role)) fail('Your role does not have access to this.', 403); next() }
