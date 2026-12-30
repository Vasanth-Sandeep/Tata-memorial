import { useEffect, useState, type ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { MODULES } from '../shared/modules.ts'
import { api, can, homeOf, session, startStream, useEvent, type Me } from './lib/api.ts'
import { toast, Toasts } from './ui/kit.tsx'
import { Shell } from './ui/Shell.tsx'
import { Login } from './pages/Login.tsx'
import { SelfRegister } from './pages/Register.tsx'
import * as Pt from './pages/Patient.tsx'
import * as R from './pages/Desk.tsx'
import * as D from './pages/Doctor.tsx'
import * as U from './pages/IcuPages.tsx'
import * as P from './pages/Pharmacy.tsx'
import * as A from './pages/Admin.tsx'
import { Users } from './pages/Users.tsx'

function Area({ module, children }: { module: string | null; children: ReactNode }) {
  const [, redraw] = useState(0), me = session.me
  // The administrator can change someone's modules while they are signed in.
  const refresh = () => { if (session.me?.role !== 'patient' && session.token) api<Me>('/me').then(now => { const was = session.me; if (!was || JSON.stringify(was) === JSON.stringify(now)) return; session.update(now); redraw(n => n + 1); if (was.modules && String(was.modules) !== String(now.modules)) toast('info', 'Your modules were updated', 'The menu now shows what the administrator chose.') }).catch(() => {}) }
  useEvent('access', refresh); useEvent('*', refresh)
  useEffect(() => { startStream(); refresh() }, [])
  if (!me || !session.token) return <Navigate to="/" replace />
  if (module ? !can(module) : me.role !== 'patient') return <Navigate to={homeOf(me)} replace />
  return <Shell me={me}>{children}</Shell>
}
const area = (module: string | null, path: string, el: ReactNode) => <Route key={path} path={path} element={<Area key={path} module={module}>{el}</Area>} />
const page = (path: string, el: ReactNode) => area(null, path, el)
const PAGES: Record<string, ReactNode> = {
  overview: <A.Overview />, today: <D.Today />, register: <R.Arrive />, patients: <R.Patients />, queue: <R.Queue />, tracking: <A.Tracking />, log: <A.MoveLog />, simulator: <A.Simulator />,
  icu: <U.Ward />, orders: <P.Counter />, stock: <P.Stock />, transfers: <P.Transfers />, summary: <A.PharmacySummary />, users: <Users />, audit: <A.Audit />,
}
export function App() {
  const { pathname } = useLocation()
  useEffect(() => { scrollTo(0, 0) }, [pathname])
  return <><Routes>
    <Route path="/" element={<Login />} /><Route path="/register" element={<SelfRegister />} />
    {page('/patient', <Pt.Home />)}{page('/patient/map', <Pt.Directions />)}{page('/patient/book', <Pt.Book />)}{page('/patient/medicines', <Pt.Medicines />)}{page('/patient/icu', <Pt.IcuView />)}{page('/patient/visits', <Pt.Visits />)}
    {MODULES.map(m => area(m.id, `/staff/${m.id}`, PAGES[m.id]))}{area('icu', '/staff/icu/:bed', <U.Bed />)}
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes><Toasts /></>
}
