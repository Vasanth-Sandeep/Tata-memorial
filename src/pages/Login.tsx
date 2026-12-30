import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { findRoute, zoneById, FLOORS } from '../../shared/map.ts'
import { api, homeOf, session, useData, type Any } from '../lib/api.ts'
import { FloorMap } from '../ui/FloorMap.tsx'
import { Btn, Field, Input, Tabs, useAct } from '../ui/kit.tsx'
const TOUR = [['ENTRANCE', 'OPD'], ['OPD', 'LAB'], ['LAB', 'RADIOLOGY']]
export function Login() {
  const nav = useNavigate(), [kind, setKind] = useState<'patient' | 'staff'>('patient'), [name, setName] = useState(''), [secret, setSecret] = useState(''), [leg, setLeg] = useState(0), { busy, act } = useAct()
  const { data: pub } = useData('/public')
  const [part, setPart] = useState(0)
  const [from, to] = TOUR[leg], route = findRoute(from, to)!, floors = [...new Set(route.points.map(p => p.floor))], floor = floors[Math.min(part, floors.length - 1)]
  useEffect(() => { if (matchMedia('(prefers-reduced-motion: reduce)').matches) return; const t = setTimeout(() => { if (part + 1 < floors.length) setPart(part + 1); else { setPart(0); setLeg((leg + 1) % TOUR.length) } }, 6500); return () => clearTimeout(t) }, [leg, part, floors.length])
  if (session.me && session.token) return <Navigate to={homeOf(session.me)} replace />
  const enter = async (key: string, path: string, body: unknown) => { const s = await act(key, () => api(path, body)); if (s) { session.open(s); nav(homeOf(s.me)) } }
  return <div className="login">
    <section className="hero">
      <img src="/dvaic.png" alt="DvAIc" />
      <div className="pitch"><h1>Every patient, in the right place, on time.</h1><p>Wristband tracking, step-by-step directions, Tele-ICU and pharmacy for ACTREC’s NSE Hospital.</p></div>
      <div className="heromap"><FloorMap floor={floor} route={route} to={to} /><div className="herocap"><b>{zoneById(from)!.short} to {zoneById(to)!.short}</b><span>{FLOORS[floor]}, {route.metres} m, about {route.minutes} min</span></div></div>
    </section>
    <section className="signin"><div>
      <h2>Sign in</h2>
      <Tabs label="Who is signing in" value={kind} onChange={k => { setKind(k); setName(''); setSecret('') }} options={[{ id: 'patient', name: 'Patient' }, { id: 'staff', name: 'Hospital staff' }]} />
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); enter('login', '/login', { kind, name, secret }) }}>
        <Field label={kind === 'patient' ? 'Hospital ID or mobile number' : 'Username'}><Input required autoComplete="username" value={name} onChange={e => setName(e.target.value)} placeholder={kind === 'patient' ? 'NSE-10001' : ''} /></Field>
        <Field label={kind === 'patient' ? '6-digit PIN' : 'Password'} hint={kind === 'patient' ? 'Printed on your registration slip. Reception can issue a new one.' : undefined}><Input required type="password" autoComplete="current-password" inputMode={kind === 'patient' ? 'numeric' : undefined} value={secret} onChange={e => setSecret(e.target.value)} /></Field>
        <Btn type="submit" busy={busy === 'login'}>Sign in</Btn>
      </form>
      {kind === 'patient' && <p className="newhere">New to the hospital? <Link to="/register">Register and book a visit</Link></p>}
      {pub?.shortcuts?.length > 0 && <div className="quick" role="group" aria-labelledby="quick"><h3 id="quick">Demo logins</h3><p>Select one to sign in straight away. Sample data only.</p>
        <div>{pub.shortcuts.map((s: Any) => <button key={s.id} type="button" disabled={!!busy} onClick={() => enter(s.id, '/demo-login', { id: s.id })}><b>{s.label}</b><span>{s.id}</span></button>)}</div>
      </div>}
    </div></section>
  </div>
}
