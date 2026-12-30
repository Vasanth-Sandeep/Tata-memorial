import { firstModule, STANDARD } from '../../shared/modules.ts'
import { useCallback, useEffect, useRef, useState } from 'react'
export type Any = any
export interface Me { id: number; name: string; role: 'admin' | 'reception' | 'doctor' | 'nurse' | 'pharmacist' | 'staff' | 'patient'; title?: string | null; storeId?: string; uhid?: string; room?: string; specialty?: string; modules?: string[] }

// Each browser tab keeps its own login, so a patient and an admin can be open side by side.
export const session = {
  get token() { return sessionStorage.getItem('token') },
  get me(): Me | null { const s = sessionStorage.getItem('me'); return s ? JSON.parse(s) : null },
  open(s: { token: string; me: Me }) { sessionStorage.setItem('token', s.token); sessionStorage.setItem('me', JSON.stringify(s.me)) },
  update(me: Me) { sessionStorage.setItem('me', JSON.stringify(me)) },
  close() { sessionStorage.clear(); stopStream() },
}
export const modulesOf = (m: Me) => m.role === 'patient' ? [] : m.modules ?? STANDARD[m.role]
/** Whether the signed-in person can open at least one of these modules. */
export const can = (...ids: string[]) => !!session.me && ids.some(i => modulesOf(session.me!).includes(i))
export const homeOf = (m: Me) => m.role === 'patient' ? '/patient' : `/staff/${firstModule(m.role, modulesOf(m))}`

export async function api<T = Any>(path: string, body?: unknown): Promise<T> {
  let r: Response
  try {
    r = await fetch(`/api${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { ...(body !== undefined && { 'Content-Type': 'application/json' }), ...(session.token && { Authorization: `Bearer ${session.token}` }) }, body: body === undefined ? undefined : JSON.stringify(body) })
  } catch { throw new Error('Cannot reach the hospital server. Check the connection and try again.') }
  const j = await r.json().catch(() => ({}))
  if (r.status === 401 && session.token) { session.close(); location.assign('/') }
  if (!r.ok) throw new Error(j.error ?? 'Something went wrong. Please try again.')
  return j
}

// ---------- live updates ----------
type Listener = (topic: string, data: Any) => void
const listeners = new Set<Listener>()
let ctl: AbortController | null = null
export let connected = false
const emit = (t: string, d?: Any) => listeners.forEach(l => l(t, d))
export async function startStream() {
  if (ctl || !session.token) return
  const my = ctl = new AbortController()
  for (let wait = 1000; !my.signal.aborted; wait = Math.min(wait * 2, 15000)) {
    try {
      const r = await fetch('/api/events', { headers: { Authorization: `Bearer ${session.token}` }, signal: my.signal })
      if (r.status === 401) { session.close(); location.assign('/'); return }
      if (!r.ok) throw new Error('stream refused')
      connected = true; emit('connection'); emit('*'); wait = 1000
      const rd = r.body!.pipeThrough(new TextDecoderStream()).getReader()
      let buf = ''
      for (;;) {
        const { done, value } = await rd.read(); if (done) break
        buf += value; const parts = buf.split('\n\n'); buf = parts.pop()!
        for (const p of parts) if (p.startsWith('data: ')) { const e = JSON.parse(p.slice(6)); emit(e.topic, e.data) }
      }
    } catch { /* reconnect below */ }
    if (my.signal.aborted) return
    connected = false; emit('connection')
    await new Promise(f => setTimeout(f, wait))
  }
}
function stopStream() { ctl?.abort(); ctl = null; connected = false }
export function useEvent(topic: string, fn: (d: Any) => void) {
  const f = useRef(fn); f.current = fn
  useEffect(() => { const l: Listener = (t, d) => { if (t === topic) f.current(d) }; listeners.add(l); return () => { listeners.delete(l) } }, [topic])
}
/** Loads a page's data and reloads it whenever one of the topics changes on the server. */
export function useData<T = Any>(url: string | null, topics: string[] = []) {
  const [st, set] = useState<{ url: string | null; data?: T; error?: string }>({ url })
  const seq = useRef(0), key = topics.join()
  const reload = useCallback(async () => {
    if (!url) return
    const n = ++seq.current
    try { const data = await api<T>(url); if (n === seq.current) set({ url, data }) } catch (e) { if (n === seq.current) set(s => ({ url, data: s.url === url ? s.data : undefined, error: (e as Error).message })) }
  }, [url])
  useEffect(() => {
    reload(); let t: ReturnType<typeof setTimeout> | undefined
    const want = key.split(',')
    const l: Listener = x => { if (x === '*' || want.includes(x)) { clearTimeout(t); t = setTimeout(reload, 80) } }
    listeners.add(l); return () => { listeners.delete(l); clearTimeout(t); seq.current++ }
  }, [reload, key])
  return { data: st.url === url ? st.data : undefined, error: st.url === url ? st.error : undefined, reload }
}

// ---------- formatting ----------
export const rupees = (paise: number) => '₹' + (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })
export const num = (n: number) => n.toLocaleString('en-IN')
export const clock = (iso?: string | null) => iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }) : ''
export const hm = (t: string) => clock(`2026-01-01T${t}:00`)
export const day = (d: string) => new Date(d.length === 10 ? `${d}T00:00:00` : d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
export const dayShort = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })
export const age = (dob: string) => { const a = new Date(dob), b = new Date(); return b.getFullYear() - a.getFullYear() - (b.getMonth() < a.getMonth() || (b.getMonth() === a.getMonth() && b.getDate() < a.getDate()) ? 1 : 0) }
export const span = (from: string, to?: string | null) => { const m = Math.max(0, Math.round(((to ? new Date(to).getTime() : Date.now()) - new Date(from).getTime()) / 60000)); return m < 1 ? 'under 1 min' : m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 1440)} d ${Math.floor(m % 1440 / 60)} h` }
export const localDay = (add = 0) => { const d = new Date(); d.setDate(d.getDate() + add); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
export const doses: Record<string, string> = { '1-0-0': 'Morning', '0-0-1': 'Night', '1-0-1': 'Morning and night', '1-1-1': 'Morning, afternoon and night', '1-1-1-1': 'Four times a day', SOS: 'Only when needed', Once: 'One dose' }
