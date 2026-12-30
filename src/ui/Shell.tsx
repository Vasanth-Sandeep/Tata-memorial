import { useEffect, useRef, useState, type ReactNode } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import { Activity, ArrowLeftRight, Bell, Boxes, CalendarPlus, ClipboardCheck, HeartPulse, History, Home, LayoutDashboard, ListOrdered, LogOut, Map as MapIcon, Menu, Nfc, Pill, ScrollText, ShoppingBag, Stethoscope, UserPlus, Users, UserCog, WifiOff, X, type LucideIcon } from 'lucide-react'
import { MODULES, roleName } from '../../shared/modules.ts'
import { api, clock, connected, modulesOf, session, useData, useEvent, type Any, type Me } from '../lib/api.ts'
import { cx, Empty, toast } from './kit.tsx'
const PATIENT: [string, string, LucideIcon][] = [['/patient', 'Today', Home], ['/patient/map', 'Directions', MapIcon], ['/patient/book', 'Book', CalendarPlus], ['/patient/medicines', 'Medicines', Pill], ['/patient/visits', 'History', History]]
const ICONS: Record<string, LucideIcon> = { overview: LayoutDashboard, today: Stethoscope, register: UserPlus, patients: Users, queue: ListOrdered, tracking: MapIcon, log: ScrollText, simulator: Nfc, icu: HeartPulse, orders: ShoppingBag, stock: Boxes, transfers: ArrowLeftRight, summary: Activity, users: UserCog, audit: ClipboardCheck }
export function Shell({ me, children }: { me: Me; children: ReactNode }) {
  const nav = useNavigate(), [open, setOpen] = useState(false), [bell, setBell] = useState(false), [on, setOn] = useState(connected), seen = useRef<number | null>(null), pt = me.role === 'patient'
  const { data: notices, reload } = useData<Any[]>('/notices', ['notices'])
  const [lost, setLost] = useState(false)
  useEvent('connection', () => setOn(connected))
  useEffect(() => { if (on) { setLost(false); return } const t = setTimeout(() => setLost(true), 3500); return () => clearTimeout(t) }, [on])
  useEffect(() => {
    if (!notices) return; const top = notices[0]?.id ?? 0
    if (seen.current !== null) notices.filter(n => n.id > seen.current!).slice(0, 2).reverse().forEach(n => { toast(n.level, n.title, n.body); if (pt && n.level === 'danger') navigator.vibrate?.([200, 100, 200]) })
    seen.current = top
  }, [notices, pt])
  const unread = notices?.filter(n => !n.read_at).length ?? 0
  const out = async () => { await api('/logout', {}).catch(() => {}); session.close(); nav('/') }
  const link = (to: string, name: string, I: LucideIcon, size = 19) => <NavLink key={to} to={to} end={to === '/patient'} onClick={() => setOpen(false)}><I size={size} aria-hidden /><span>{name}</span></NavLink>
  const links = (cls: string) => <nav className={cls} aria-label="Main">{PATIENT.map(([to, name, I]) => link(to, name, I, cls === 'bottom' ? 21 : 19))}</nav>
  const mine = MODULES.filter(m => modulesOf(me).includes(m.id)), groups = [...new Set(mine.map(m => m.group))], titled = mine.length > 5 && groups.length > 1
  const side = <nav className="side" aria-label="Main">{groups.map(g => <div key={g} className={cx('navgroup', titled && 'titled')}>{titled && <p>{g}</p>}{mine.filter(m => m.group === g).map(m => link(`/staff/${m.id}`, m.name, ICONS[m.id]))}</div>)}</nav>
  const bellBtn = <div className="bellwrap"><button className="icon bell" aria-label={`Notifications${unread ? `, ${unread} new` : ''}`} aria-expanded={bell} onClick={() => { setBell(b => !b); if (!bell && unread) api('/notices/read', {}).then(reload) }}><Bell size={21} />{unread > 0 && <em>{unread > 9 ? '9+' : unread}</em>}</button>
    {bell && <><div className="scrim" onClick={() => setBell(false)} /><div className="notices"><header><b>Notifications</b><button className="icon" aria-label="Close" onClick={() => setBell(false)}><X size={18} /></button></header><div>{notices?.length ? notices.map(n => <div key={n.id} className={`nrow ${n.level}`}><i /><div><b>{n.title}</b><p>{n.body}</p><small>{clock(n.created_at)}</small></div></div>) : <Empty icon={Bell} title="Nothing new">Updates will appear here.</Empty>}</div></div></>}</div>
  const who = <div className="who"><span className="av" aria-hidden>{me.name.replace(/^(Dr\.|Sister) /, '').split(' ').map(x => x[0]).slice(0, 2).join('')}</span><div><b>{me.name}</b><small>{pt ? me.uhid : me.specialty ?? roleName(me)}</small></div></div>
  return <div className={cx('shell', pt ? 'pt' : 'staff')}>
    <a className="skip" href="#main">Skip to content</a>
    {pt ? <header className="top"><div><img src="/dvaic.png" alt="DvAIc" />{links('tops')}<div className="row">{bellBtn}{who}<button className="icon" aria-label="Sign out" title="Sign out" onClick={out}><LogOut size={19} /></button></div></div></header>
      : <><aside className={cx(open && 'open')}><div className="brand"><img src="/dvaic.png" alt="DvAIc" /><span>ACTREC NSE Hospital</span></div>{side}<div className="foot">{who}<button className="icon" aria-label="Sign out" title="Sign out" onClick={out}><LogOut size={19} /></button></div></aside>{open && <div className="scrim dark" onClick={() => setOpen(false)} />}</>}
    <div className="main">{lost && <div className="offline" role="alert"><WifiOff size={16} aria-hidden />Live updates are paused. Reconnecting.</div>}
      {!pt && <div className="bar"><button className="icon menu" aria-label="Open menu" onClick={() => setOpen(true)}><Menu size={22} /></button><img src="/dvaic.png" alt="DvAIc" /><span className="grow" /><span className="bardate">{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</span>{bellBtn}</div>}
      <main id="main" tabIndex={-1}>{children}</main></div>
    {pt && links('bottom')}
  </div>
}
export const Head = ({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) => <div className="head"><div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>{children && <div className="row">{children}</div>}</div>
