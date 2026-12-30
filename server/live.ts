import type { Request, Response } from 'express'
import { now, run } from './db.ts'
import type { Me } from './auth.ts'

interface Client { res: Response; fresh: () => Me | null }
const clients = new Set<Client>()
export type Topic = 'tracking' | 'bookings' | 'pharmacy' | 'icu' | 'vitals' | 'notices' | 'access'

let muted = false
/** Runs fn without telling browsers about each step. */
export function quiet(fn: () => void) { muted = true; try { fn() } finally { muted = false } }

/** Tells browsers that something changed. Patients only ever receive events about themselves. */
export function publish(topic: Topic, opt: { patientId?: number | null; data?: unknown; staffOnly?: boolean; patientOnly?: boolean } = {}) {
  if (muted) return
  const staff = `data: ${JSON.stringify({ topic, patientId: opt.patientId ?? null, data: opt.data })}\n\n`
  const own = `data: ${JSON.stringify({ topic, data: opt.patientOnly ? opt.data : undefined })}\n\n`
  for (const c of clients) {
    const me = c.fresh(); if (!me) { c.res.end(); clients.delete(c); continue }
    if (me.role === 'patient') { if (!opt.staffOnly && opt.patientId === me.id) c.res.write(own) }
    else if (opt.patientOnly) continue
    else if (topic !== 'vitals' || me.modules?.includes('icu')) c.res.write(staff)
  }
}
export function subscribe(req: Request, res: Response, fresh: () => Me | null) {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' })
  res.flushHeaders(); res.write(': connected\n\n')
  const c = { res, fresh }; clients.add(c)
  const beat = setInterval(() => res.write(': beat\n\n'), 20000)
  req.on('close', () => { clearInterval(beat); clients.delete(c) })
}
export function notifyPatient(patientId: number, level: 'info' | 'success' | 'warning' | 'danger', title: string, body: string) {
  run('INSERT INTO notices(patient_id,level,title,body,created_at) VALUES(?,?,?,?,?)', patientId, level, title, body, now())
  publish('notices', { patientId })
}
/** Staff see it only while their login includes the module it is about. */
export function notifyRole(role: string, module: string, level: 'info' | 'success' | 'warning' | 'danger', title: string, body: string) {
  run('INSERT INTO notices(role,module,level,title,body,created_at) VALUES(?,?,?,?,?,?)', role, module, level, title, body, now())
  publish('notices', { staffOnly: true })
}
