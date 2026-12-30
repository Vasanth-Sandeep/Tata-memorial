import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, ArrowUp, Building2, CalendarPlus, Check, CheckCircle2, CornerUpLeft, CornerUpRight, CreditCard, HeartPulse, Landmark, MapPin, MapPinOff, Nfc, Package, Pill, Smartphone, Store, type LucideIcon } from 'lucide-react'
import { findRoute, FLOORS, zoneById, ZONES } from '../../shared/map.ts'
import { api, clock, day, dayShort, doses, hm, rupees, span, useData, useEvent, type Any } from '../lib/api.ts'
import { BookingForm } from '../ui/Booking.tsx'
import { FloorMap, ZICON } from '../ui/FloorMap.tsx'
import { Camera, Monitor, Trend } from '../ui/Icu.tsx'
import { Head } from '../ui/Shell.tsx'
import { Btn, cx, Dialog, Empty, Loading, Note, Panel, Select, Tag, useAct } from '../ui/kit.tsx'
export const RESULT: Record<string, [string, 'green' | 'red' | 'grey' | 'amber']> = { correct: ['Correct place', 'green'], wrong: ['Wrong area', 'red'], safety: ['Left ICU zone', 'red'], passing: ['Passing', 'grey'] }
const TOPICS = ['tracking', 'bookings', 'pharmacy', 'icu']
const statusTag = (b: Any) => b.status === 'called' ? <Tag tone="green">Go in now</Tag> : b.status === 'arrived' ? <Tag tone="blue">Waiting, {b.token}</Tag> : b.status === 'completed' ? <Tag tone="green" icon={Check}>Completed</Tag> : b.status === 'cancelled' ? <Tag>Cancelled</Tag> : <Tag>Booked</Tag>

/** Full-width warning that stays until the wristband is seen somewhere valid. */
function WrongPlace({ h }: { h: Any }) {
  const bad = h.last && !h.last.left_at && ['wrong', 'safety'].includes(h.last.result); if (!bad) return null
  const z = zoneById(h.last.zone_id)!, t = zoneById(h.last.expected_zone)
  return <section className="wrongplace" role="alert"><span className="sign" aria-hidden><MapPinOff size={34} /></span><div><h2>{h.last.result === 'safety' ? 'Please wait here for a nurse' : 'You are entering the wrong area'}</h2><p>{h.last.result === 'safety' ? <>You are at {z.name}, outside the ICU. Staff have been told.</> : t ? <>You are at <b>{z.name}</b>. Your visit is at <b>{t.name}</b>, {FLOORS[t.floor].toLowerCase()}.</> : <>You are at <b>{z.name}</b>. You have no booking here today. Please ask at the help desk.</>}</p></div>{h.last.result === 'wrong' && <Link className="btn light" to={`/patient/map${t ? '' : '?to=HELP'}`}>Show me the way<ArrowRight size={18} aria-hidden /></Link>}</section>
}
export function Home() {
  const { data: h, error } = useData('/my/home', TOPICS), { busy, act } = useAct()
  if (!h) return <Loading error={error} />
  const n = h.next, z = zoneById(n?.zone_id), here = zoneById(h.patient.current_zone), today = h.bookings.filter((b: Any) => b.date === h.today), later = h.bookings.filter((b: Any) => b.date > h.today), nb = today.find((b: Any) => b.id === n?.id)
  const route = n && here ? findRoute(here.id, n.zone_id) : null, order = h.rx.find((r: Any) => ['placed', 'packing', 'ready'].includes(r.order?.status)), unpaid = h.rx.filter((r: Any) => r.status === 'unpaid')
  return <div className="stack">
    <Head title={`Hello, ${h.patient.name.split(' ')[0]}`} sub={h.tag ? <>Wristband <span className="mono">{h.tag.code}</span>{here ? <>, last seen at {here.name} at {clock(h.patient.zone_since)}</> : ', not seen by a gateway yet'}</> : 'No wristband yet'} />
    <WrongPlace h={h} />
    {!h.tag && <Note level="warning" title="Collect your wristband at reception">Reception will link a 6-digit wristband to you. It lets the hospital guide you and record your arrival.</Note>}
    {h.icu && <Link className="icucard" to="/patient/icu"><HeartPulse size={30} aria-hidden /><div><b>See the ICU bedside</b><span>Live camera and readings for {h.patient.name}</span></div><ArrowRight size={22} aria-hidden /></Link>}
    {n ? <section className={cx('nextup', n.status)}><div className="nx"><h2>{n.status === 'called' ? 'It is your turn' : n.status === 'arrived' ? 'You have arrived' : 'Your next stop'}</h2><b className="big">{n.kind === 'consult' ? n.doctor : n.service}</b><p>{n.kind === 'consult' ? `${n.specialty}, ` : ''}{z?.name}{n.room && `, ${n.room}`}</p><p className="when">{hm(n.time)} today{n.status === 'booked' && z && `, ${FLOORS[z.floor].toLowerCase()}`}</p>
      {n.status === 'booked' && <Link className="btn light" to="/patient/map">{route?.minutes ? `Show me the way, ${route.minutes} min walk` : 'Show me the way'}<ArrowRight size={18} aria-hidden /></Link>}</div>
      {n.token ? <div className="token"><span>Your token</span><b>{n.token}</b><span>{n.status === 'called' ? `Please go in${n.room ? ` to ${n.room}` : ''} now` : nb?.ahead ? `${nb.ahead} ahead of you, about ${nb.wait} min` : 'You are next'}</span></div> : z && <div className="mini"><FloorMap floor={here && here.floor !== z.floor ? here.floor : z.floor} route={route} you={here?.id} to={z.id} wrong={h.last?.result === 'wrong' && !h.last.left_at} /></div>}
    </section> : <Panel><Empty icon={CalendarPlus} title="No visits left today">Book a doctor, test or scan when you need one.<br /><Link className="btn primary" to="/patient/book">Book a visit</Link></Empty></Panel>}
    {order && <Link to="/patient/medicines" className={cx('ordercard', order.order.status)}><Package size={28} aria-hidden /><div><b>{order.order.status === 'ready' ? 'Your medicines are ready' : order.order.status === 'packing' ? 'Your medicines are being packed' : 'Pharmacy has your order'}</b><span>{order.order.store}</span></div><strong className="mono">{order.order.token}</strong></Link>}
    {unpaid.length > 0 && <Link to="/patient/medicines" className="ordercard"><Pill size={28} aria-hidden /><div><b>{unpaid.length === 1 ? 'Prescription ready to order' : `${unpaid.length} prescriptions ready to order`}</b><span>Pay here and collect with a token</span></div><strong>{rupees(unpaid.reduce((a: number, r: Any) => a + r.total, 0))}</strong></Link>}
    {[['Today', today], ['Coming up', later]].map(([t, xs]: Any) => xs.length > 0 && <Panel key={t} title={t} flush><ul className="visits">{xs.map((b: Any) => { const I = ZICON[b.zone_id]; return <li key={b.id}><span className="av" aria-hidden><I size={19} /></span><div><b>{b.kind === 'consult' ? `${b.doctor}, ${b.specialty.toLowerCase()}` : b.service}</b><span>{b.date > h.today && `${dayShort(b.date)}, `}{hm(b.time)}, {zoneById(b.zone_id)?.short}{b.arrived_at && `, arrived ${clock(b.arrived_at)}`}</span>{b.prep && b.status === 'booked' && <small>{b.prep}</small>}</div>{statusTag(b)}{b.status === 'booked' && <Btn kind="plain" small busy={busy === `c${b.id}`} onClick={() => { if (confirm(`Cancel ${b.service} at ${hm(b.time)}?`)) act(`c${b.id}`, () => api(`/my/bookings/${b.id}/cancel`, {}), 'Booking cancelled') }}>Cancel</Btn>}</li> })}</ul></Panel>)}
  </div>
}

const SI: Record<string, LucideIcon> = { start: MapPin, straight: ArrowUp, left: CornerUpLeft, right: CornerUpRight, lift: Building2, arrive: CheckCircle2 }
export function Directions() {
  const { data: h, error } = useData('/my/home', TOPICS), asked = new URLSearchParams(location.search).get('to'), [pick, setPick] = useState(asked ?? ''), [fl, setFl] = useState<number | null>(null)
  const order = h?.rx.find((r: Any) => r.order?.status === 'ready')?.order, to = pick || h?.next?.zone_id || order?.zone_id || '', from = h?.patient.current_zone ?? 'ENTRANCE'
  useEffect(() => setFl(null), [from, to])
  if (!h) return <Loading error={error} />
  const a = zoneById(from)!, b = zoneById(to), r = b ? findRoute(from, to) : null, floor = fl ?? a.floor, wrong = h.last && !h.last.left_at && h.last.result === 'wrong', there = r && !r.points.length
  return <div className="stack"><Head title={b ? `To ${b.name}` : 'Find your way'} sub={r && !there ? `${r.metres} m, about ${r.minutes} min. The map moves with your wristband.` : there ? 'You are here.' : 'Choose where you want to go.'}>
    <label className="goto"><span>Go to</span><Select value={pick} onChange={e => setPick(e.target.value)}><option value="">{h.next ? `My next visit (${zoneById(h.next.zone_id)?.short})` : 'Choose a place'}</option>{ZONES.filter(z => z.kind !== 'restricted').map(z => <option key={z.id} value={z.id}>{z.name}</option>)}</Select></label></Head>
    <WrongPlace h={h} />
    {there && <Note level="success" title={`You have arrived at ${b!.short}`}>{h.next?.token && h.next.zone_id === to ? `Your token is ${h.next.token}. Please take a seat until you are called.` : 'You are in the right place.'}</Note>}
    <div className="wayfind"><Panel flush><FloorMap floor={floor} onFloor={setFl} route={r} you={from} to={to} wrong={wrong} floorNote={f => f === a.floor ? 'You' : f === b?.floor ? 'Destination' : null} /></Panel>
      {r && !there && <Panel title="Step by step"><ol className="dirs">{r.steps.map((s, i) => { const I = SI[s.icon]; return <li key={i} className={cx(s.icon, s.floor === floor && 'on')}><button onClick={() => setFl(s.icon === 'lift' ? b!.floor : s.floor)}><i><I size={19} aria-hidden /></i><span>{s.text}</span></button></li> })}</ol>{!h.patient.current_zone && <p className="muted">Starting from the main entrance until a gateway sees your wristband.</p>}</Panel>}</div></div>
}
export function Book() { const nav = useNavigate(); return <div className="stack"><Head title="Book a visit" sub="Choose a doctor, test, scan or treatment." /><Panel><BookingForm url="/my/bookings" onDone={() => nav('/patient')} /></Panel></div> }

const METHODS: [string, string, LucideIcon][] = [['UPI', 'Any UPI app', Smartphone], ['Card', 'Debit or credit card', CreditCard], ['Net banking', 'All major banks', Landmark]]
const STAGES: [string, string][] = [['placed', 'Order received'], ['packing', 'Being packed'], ['ready', 'Ready to collect'], ['collected', 'Collected']]
export function Medicines() {
  const { data: rx, error } = useData<Any[]>('/my/prescriptions', ['pharmacy']), [pay, setPay] = useState<Any>(null)
  if (!rx) return <Loading error={error} />
  return <div className="stack"><Head title="Medicines" sub="Review your prescription, pay, then collect with your token." />
    {!rx.length && <Panel><Empty icon={Pill} title="No prescriptions yet">When a doctor prescribes medicine, it appears here.</Empty></Panel>}
    {rx.map(r => { const o = r.order && r.order.status !== 'cancelled' ? r.order : null, at = o ? STAGES.findIndex(s => s[0] === o.status) : -1
      return <section className="rx" key={r.id}>
        {o && o.status !== 'collected' && <div className={cx('pickup', o.status)}><div><span>{o.status === 'ready' ? 'Show or say this token at the counter' : 'Your pickup token'}</span><b className="mono">{o.token}</b><span>{o.store}</span></div><ol>{STAGES.map(([k, n], i) => <li key={k} className={cx(i <= at && 'done', i === at && 'now')}><i>{i <= at && <Check size={14} />}</i><span>{n}</span>{i <= at && <small>{clock(o[`${k === 'placed' ? 'paid' : k}_at`])}</small>}</li>)}</ol>{o.status === 'ready' && <Link className="btn light" to={`/patient/map?to=${o.zone_id}`}>Directions to {o.store.toLowerCase()}<ArrowRight size={18} aria-hidden /></Link>}</div>}
        <header><div><h2>{r.diagnosis}</h2><p>{r.doctor}, {day(r.created_at)}</p></div>{o?.status === 'collected' ? <Tag tone="green" icon={Check}>Collected {new Date(o.collected_at).toDateString() === new Date().toDateString() ? clock(o.collected_at) : day(o.collected_at)}</Tag> : o ? <Tag tone="blue">Paid {rupees(o.amount_paise)}</Tag> : <Tag tone="amber">Not paid</Tag>}</header>
        <ul className="meds">{r.items.map((i: Any) => <li key={i.id}><div><b>{i.name} {i.strength}</b><span>{doses[i.dose] ?? i.dose}, for {i.days} {i.days === 1 ? 'day' : 'days'}{i.instructions && `, ${i.instructions.toLowerCase()}`}</span></div><span>{i.qty} {i.unit}{i.qty > 1 && 's'}</span><b>{rupees(i.qty * i.price_paise)}</b></li>)}</ul>
        {r.advice && <p className="advice">{r.advice}</p>}
        {r.order?.status === 'cancelled' && <Note level="warning" title="Your last order was cancelled">{r.order.cancel_reason}. The simulated payment was reversed. You can order again.</Note>}
        {r.status === 'unpaid' && <footer><div><span>Total</span><b>{rupees(r.total)}</b></div><Btn onClick={() => setPay(r)}>Review and pay</Btn></footer>}
      </section> })}
    {pay && <Pay rx={rx.find(r => r.id === pay.id)} close={() => setPay(null)} />}</div>
}
function Pay({ rx, close }: { rx: Any; close: () => void }) {
  const [store, setStore] = useState<string>(rx.options.find((o: Any) => o.id === rx.store_id && !o.missing.length)?.id ?? rx.options.find((o: Any) => !o.missing.length)?.id ?? ''), [how, setHow] = useState('UPI'), [done, setDone] = useState<Any>(null), { busy, act } = useAct()
  if (done) return <Dialog title="Order placed" onClose={close}><div className="paid"><CheckCircle2 size={52} aria-hidden /><p>Your pickup token</p><b className="mono">{done.token}</b><p>The pharmacy has the same number. We will tell you when your medicines are ready.</p><Btn onClick={close}>Track my order</Btn></div></Dialog>
  return <Dialog title="Pay for medicines" onClose={close}><div className="stack">
    <div><h3>Collect from</h3><div className="options one">{rx.options.map((o: Any) => <button type="button" key={o.id} disabled={o.missing.length > 0} aria-pressed={store === o.id} onClick={() => setStore(o.id)}><span className="av" aria-hidden><Store size={19} /></span><span><b>{o.name}</b><small>{o.missing.length ? `Out of stock: ${o.missing.join(', ')}` : `All items in stock, ${FLOORS[zoneById(o.zone_id)!.floor].toLowerCase()}`}</small></span></button>)}</div>{!rx.options.some((o: Any) => !o.missing.length) && <Note level="warning" title="No single pharmacy has every item">Please ask at the central pharmacy. They can move stock between stores.</Note>}</div>
    <div><h3>Pay with</h3><div className="options one">{METHODS.map(([k, n, I]) => <button type="button" key={k} aria-pressed={how === k} onClick={() => setHow(k)}><span className="av" aria-hidden><I size={19} /></span><span><b>{k}</b><small>{n}</small></span></button>)}</div></div>
    <Note>This is a simulated payment. No money is taken and no bank details are needed.</Note>
    <Btn disabled={!store} busy={!!busy} onClick={async () => { const r = await act('pay', () => api(`/my/prescriptions/${rx.id}/pay`, { storeId: store, method: how })); if (r) setDone(r) }}>Pay {rupees(rx.total)}</Btn></div></Dialog>
}
export function IcuView() {
  const { data, error } = useData('/my/icu', ['icu']), [v, setV] = useState<Any>(null)
  useEvent('vitals', d => d && setV(d))
  if (!data) return <Loading error={error} />
  const b = data.bed; if (!b) return <Panel><Empty icon={HeartPulse} title="Not in the ICU">The bedside view is available only while the patient is in an ICU bed.</Empty></Panel>
  const live = v ?? { ...b.vitals, level: b.level }, msg: Any = { stable: ['success', 'Readings are steady', 'The care team is watching around the clock.'], caution: ['info', 'The team is watching a reading closely', 'Small changes are common in the ICU. Staff can see this too.'], critical: ['warning', 'The care team is attending', 'Staff have been alerted. Please speak to the nurse if you have questions.'] }[live.level as string]
  return <div className="stack"><Head title={`${b.patient}, ICU bed ${b.bed}`} sub={`Under the care of ${b.doctor}. In the ICU for ${span(b.admitted_at)}.`} /><Note level={msg[0]} title={msg[1]}>{msg[2]}</Note>
    <div className="bedside"><Camera bed={b.bed} vitals={live} support={b.support} paused={!!b.camera_paused} /><Monitor v={live} level={live.level} simple /></div>
    <Panel title="Last 15 minutes"><div className="trends"><Trend data={b.history} k="hr" name="Heart rate" unit="bpm" /><Trend data={b.history} k="spo2" name="Oxygen" unit="%" /></div></Panel><p className="muted">Camera and readings are simulated until the bedside equipment is installed.</p></div>
}
export function Visits() {
  const { data, error } = useData('/my/visits', TOPICS); if (!data) return <Loading error={error} />
  return <div className="stack"><Head title="History" sub="Your bookings and where your wristband has been seen." /><div className="cols2">
    <Panel title="Bookings" flush>{data.bookings.length ? <ul className="visits">{data.bookings.map((b: Any) => <li key={b.id}><div><b>{b.service}</b><span>{day(b.date)}, {hm(b.time)}{b.doctor && `, ${b.doctor}`}</span></div>{statusTag(b)}</li>)}</ul> : <Empty title="No bookings yet" />}</Panel>
    <Panel title="Movements" flush>{data.movements.length ? <Trail rows={data.movements} /> : <Empty icon={Nfc} title="Nothing recorded yet">Your path appears once a gateway sees your wristband.</Empty>}</Panel></div></div>
}
export const Trail = ({ rows }: { rows: Any[] }) => <ol className="trail">{rows.map(m => <li key={m.id} className={m.result}><i /><div><b>{zoneById(m.zone_id)?.name}</b><span>{day(m.entered_at)}, {clock(m.entered_at)}{m.left_at ? ` to ${clock(m.left_at)} (${span(m.entered_at, m.left_at)})` : ', still here'}</span>{m.note && <small>{m.note}</small>}</div><Tag tone={RESULT[m.result][1]}>{RESULT[m.result][0]}</Tag></li>)}</ol>
