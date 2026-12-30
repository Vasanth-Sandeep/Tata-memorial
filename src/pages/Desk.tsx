import { useRef, useState } from 'react'
import { AlertTriangle, CalendarPlus, KeyRound, Nfc, Printer, UserPlus, Users } from 'lucide-react'
import { zoneById, ZONES } from '../../shared/map.ts'
import { age, api, can, clock, day, hm, rupees, session, span, useData, type Any } from '../lib/api.ts'
import { BookingForm } from '../ui/Booking.tsx'
import { Head } from '../ui/Shell.tsx'
import { Btn, Dialog, Empty, Loading, Note, Panel, SearchBox, Tabs, Tag, useAct } from '../ui/kit.tsx'
import { PatientForm, Slip, Steps } from './Register.tsx'
import { Trail } from './Patient.tsx'

/** Six boxes for the number printed on the wristband. Typing, pasting and USB readers all work. */
export function BandInput({ value, onChange, onEnter }: { value: string; onChange: (v: string) => void; onEnter?: () => void }) {
  const r = useRef<HTMLInputElement>(null)
  return <div className="band" onClick={() => r.current?.focus()}><input ref={r} autoFocus aria-label="6-digit wristband ID" inputMode="numeric" autoComplete="off" value={value} onChange={e => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))} onKeyDown={e => e.key === 'Enter' && value.length === 6 && onEnter?.()} />{Array.from({ length: 6 }, (_, i) => <span key={i} aria-hidden className={i === value.length ? 'cur' : value[i] ? 'full' : ''}>{value[i] ?? ''}</span>)}</div>
}
export function BandForm({ p, onDone }: { p: Any; onDone: () => void }) {
  const [code, setCode] = useState(''), { busy, act } = useAct()
  const go = async () => { if (await act('t', () => api(`/patients/${p.id}/tag`, { code }), `Wristband ${code} linked to ${p.name}`)) onDone() }
  return <div className="bandform"><div className="bandart" aria-hidden><div className="strap" /><div className="chip"><Nfc size={30} /><b>{code.padEnd(6, '•')}</b><small>{p.name}</small></div><div className="strap" /></div><div><h3>Enter the 6-digit ID on the wristband</h3><p className="muted">Fasten the band on {p.name}’s wrist, then type the number printed on it.</p><BandInput value={code} onChange={setCode} onEnter={go} /><Btn icon={Nfc} disabled={code.length < 6} busy={!!busy} onClick={go}>Link wristband</Btn></div></div>
}
export function Arrive() {
  const [step, setStep] = useState(0), [p, setP] = useState<Any>(null), [bk, setBk] = useState<Any[]>([]), [mode, setMode] = useState<'new' | 'old'>('new'), [q, setQ] = useState('')
  const found = useData<Any[]>(mode === 'old' && step === 0 ? `/patients?q=${encodeURIComponent(q)}` : null, ['tracking', 'bookings'])
  const reset = () => { setStep(0); setP(null); setBk([]); setQ('') }
  return <div className="stack"><Head title="Register and wristband" sub="Register the patient, book the visit, then link the wristband.">{step > 0 && <Btn kind="plain" onClick={reset} icon={UserPlus}>Start another patient</Btn>}</Head>
    <Steps at={step} names={['Patient', 'Booking', 'Wristband', 'Done']} />
    {step === 0 && <Panel title={<Tabs label="Patient type" value={mode} onChange={setMode} options={[{ id: 'new', name: 'New patient' }, { id: 'old', name: 'Already registered' }]} />}>
      {mode === 'new' ? <PatientForm staff onDone={r => { setP(r); setStep(1) }} /> : <div className="stack"><SearchBox autoFocus value={q} onChange={setQ} placeholder="Name, hospital ID, mobile or wristband" />{!found.data ? <Loading error={found.error} /> : found.data.length ? <ul className="visits pickable">{found.data.slice(0, 12).map(x => <li key={x.id}><button onClick={() => { setP(x); setStep(x.today ? 2 : 1) }}><div><b>{x.name}</b><span>{x.uhid}, {age(x.dob)} years, {x.phone}</span></div>{x.today > 0 && <Tag tone="blue">{x.today} today</Tag>}{x.tag ? <Tag tone="green" icon={Nfc}>{x.tag}</Tag> : <Tag>No wristband</Tag>}</button></li>)}</ul> : <Empty icon={Users} title="No patient found">Check the spelling, or register a new patient.</Empty>}</div>}</Panel>}
    {step > 0 && p?.pin && <Slip p={p} />}
    {step === 1 && <Panel title={`Book for ${p.name}`} side={<Btn kind="plain" small onClick={() => setStep(2)}>{bk.length ? 'Continue to wristband' : 'Skip booking'}</Btn>}>{bk.map(b => <Note key={b.id} level="success">{b.service.name}, {day(b.date)} at {hm(b.time)}</Note>)}<BookingForm key={bk.length} staff url={`/patients/${p.id}/bookings`} onDone={b => { setBk(x => [...x, b]); setStep(2) }} /></Panel>}
    {step === 2 && <Panel title="Link the wristband" side={<Btn kind="plain" small icon={CalendarPlus} onClick={() => setStep(1)}>Add another booking</Btn>}>{p.tag && <Note level="warning" title={`${p.name} already wears ${p.tag}`}>Linking a new band replaces it.</Note>}<BandForm p={p} onDone={() => setStep(3)} /></Panel>}
    {step === 3 && <Panel><Empty icon={Nfc} title={`${p.name} is ready to go`}>The wristband is active. The patient can sign in with {p.uhid} and follow the map.<br /><span className="row mid">{p.pin && <Btn kind="plain" icon={Printer} onClick={() => print()}>Print slip</Btn>}<Btn icon={UserPlus} onClick={reset}>Next patient</Btn></span></Empty></Panel>}</div>
}
export function Patients() {
  const [q, setQ] = useState(''), [id, setId] = useState<number | null>(null), { data, error } = useData<Any[]>(`/patients?q=${encodeURIComponent(q)}`, ['tracking', 'bookings', 'icu'])
  return <div className="stack"><Head title="Patients" sub="Open a patient to see visits, movements and details."><SearchBox value={q} onChange={setQ} placeholder="Name, hospital ID, mobile or wristband" /></Head>
    <Panel flush>{!data ? <Loading error={error} /> : !data.length ? <Empty icon={Users} title="No patient found">Try a different name or number.</Empty> : <div className="tablewrap"><table><thead><tr><th>Patient</th><th>Age and sex</th><th>Mobile</th><th>Wristband</th><th>Now at</th><th>Bookings today</th><th /></tr></thead><tbody>{data.map(p => <tr key={p.id}><td><b>{p.name}</b><small>{p.uhid}</small></td><td>{age(p.dob)}, {p.sex.toLowerCase()}</td><td className="mono">{p.phone}</td><td>{p.tag ? <span className="mono">{p.tag}</span> : <span className="muted">None</span>}</td><td>{p.bed ? `ICU bed ${p.bed}` : zoneById(p.current_zone)?.short ?? <span className="muted">Not seen</span>}{p.current_zone && <small>since {clock(p.zone_since)}</small>}</td><td>{p.today || <span className="muted">None</span>}</td><td className="end"><Btn kind="soft" small onClick={() => setId(p.id)} aria-label={`Open ${p.name}`}>Open</Btn></td></tr>)}</tbody></table></div>}</Panel>
    {id && <PatientCard id={id} close={() => setId(null)} />}</div>
}
export function PatientCard(p: { id: number; close: () => void }) {
  return can('patients', 'register', 'today') ? <Card {...p} /> : <Dialog title="Patient details" onClose={p.close}><Note title="Your login does not include Patients">Ask the administrator to add that module if you need it.</Note></Dialog>
}
function Card({ id, close }: { id: number; close: () => void }) {
  const { data: p, error, reload } = useData(`/patients/${id}`, ['tracking', 'bookings']), [tab, setTab] = useState<'visits' | 'path' | 'rx' | 'tag' | 'book'>('visits'), [pin, setPin] = useState(''), { busy, act } = useAct(), desk = can('register')
  return <Dialog title={p?.name ?? 'Patient'} onClose={close} wide>{!p ? <Loading error={error} /> : <div className="stack">
    <dl className="facts"><div><dt>Hospital ID</dt><dd>{p.uhid}</dd></div><div><dt>Age and sex</dt><dd>{age(p.dob)}, {p.sex.toLowerCase()}</dd></div><div><dt>Mobile</dt><dd>{p.phone}</dd></div><div><dt>Blood group</dt><dd>{p.blood_group ?? 'Not known'}</dd></div><div><dt>Wristband</dt><dd>{p.tag ?? 'None'}</dd></div><div><dt>Now at</dt><dd>{p.bed ? `ICU bed ${p.bed}` : zoneById(p.current_zone)?.short ?? 'Not seen'}</dd></div></dl>
    {p.allergies && <Note level="danger" title={`Allergy: ${p.allergies}`} />}
    <Tabs label="Patient details" value={tab} onChange={setTab} options={[{ id: 'visits', name: 'Visits' }, { id: 'path', name: 'Movements' }, ...(p.prescriptions ? [{ id: 'rx' as const, name: 'Prescriptions' }] : []), ...(desk ? [{ id: 'book' as const, name: 'New booking' }, { id: 'tag' as const, name: 'Wristband and PIN' }] : [])]} />
    {tab === 'visits' && (p.bookings.length ? <ul className="visits">{p.bookings.map((b: Any) => <li key={b.id}><div><b>{b.service}</b><span>{day(b.date)}, {hm(b.time)}{b.doctor && `, ${b.doctor}`}</span>{b.arrived_at && <small>Arrived {clock(b.arrived_at)}, token {b.token}</small>}</div><Tag tone={b.status === 'completed' ? 'green' : b.status === 'cancelled' ? 'grey' : 'blue'}>{b.status[0].toUpperCase() + b.status.slice(1)}</Tag>{desk && b.status === 'booked' && <Btn small kind="plain" onClick={() => { if (confirm(`Cancel ${b.service}?`)) act('x', () => api(`/bookings/${b.id}/cancel`, {}), 'Booking cancelled') }}>Cancel</Btn>}</li>)}</ul> : <Empty title="No visits yet" />)}
    {tab === 'path' && (p.movements.length ? <Trail rows={p.movements} /> : <Empty icon={Nfc} title="No movements recorded" />)}
    {tab === 'rx' && (p.prescriptions.length ? <ul className="visits">{p.prescriptions.map((r: Any) => <li key={r.id}><div><b>{r.diagnosis}</b><span>{day(r.created_at)}, {r.doctor}</span><small>{r.items.map((i: Any) => `${i.name} ${i.strength} x${i.qty}`).join(', ')}</small></div><b>{rupees(r.total)}</b><Tag tone={r.status === 'collected' ? 'green' : r.status === 'ordered' ? 'blue' : 'amber'}>{r.status === 'unpaid' ? 'Not paid' : r.status === 'ordered' ? `Token ${r.order.token}` : 'Collected'}</Tag></li>)}</ul> : <Empty title="No prescriptions" />)}
    {tab === 'book' && <BookingForm staff url={`/patients/${id}/bookings`} onDone={() => { reload(); setTab('visits') }} />}
    {tab === 'tag' && <><BandForm p={p} onDone={reload} /><div className="row">{p.tag && <Btn kind="plain" busy={busy === 'rel'} onClick={() => { if (confirm(`Release wristband ${p.tag}? Tracking stops for ${p.name}.`)) act('rel', () => api(`/patients/${id}/tag/release`, {}), 'Wristband released').then(reload) }}>Release wristband {p.tag}</Btn>}<Btn kind="plain" icon={KeyRound} busy={busy === 'pin'} onClick={async () => { if (!confirm('Issue a new PIN? The old PIN stops working.')) return; const r = await act('pin', () => api(`/patients/${id}/pin`, {})); if (r) setPin(r.pin) }}>Issue new PIN</Btn></div>{pin && <Slip p={{ uhid: p.uhid, pin }} />}</>}
  </div>}</Dialog>
}
export function Queue() {
  const zones = ZONES.filter(z => z.kind === 'care' && z.id !== 'BLOOD'), [zone, setZone] = useState('OPD'), { data, error } = useData<Any[]>(`/queue?zone=${zone}`, ['bookings', 'tracking'])
  return <div className="stack"><Head title="Department queues" sub="Patients join the queue when a gateway sees their wristband at the department." /><Tabs label="Department" value={zone} onChange={setZone} options={zones.map(z => ({ id: z.id, name: z.short }))} />{!data ? <Loading error={error} /> : <QueueTable rows={data} canCall={session.me!.role !== 'reception'} />}</div>
}
export function QueueTable({ rows, canCall, onOpen }: { rows: Any[]; canCall: boolean; onOpen?: (b: Any) => void }) {
  const { busy, act } = useAct(), step = (b: Any, to: string) => act(`${b.id}`, () => api(`/queue/${b.id}/${to}`, {}))
  if (!rows.length) return <Panel><Empty icon={Users} title="No bookings today">New bookings appear here straight away.</Empty></Panel>
  return <Panel flush><div className="tablewrap"><table><thead><tr><th>Token</th><th>Patient</th><th>Booked</th><th>Visit</th><th>Status</th><th /></tr></thead><tbody>{rows.map(b => <tr key={b.id} className={b.status}><td className="tok">{b.token ?? <span className="muted">Not here yet</span>}</td><td><b>{b.patient}</b><small>{b.uhid}, {age(b.dob)} years</small>{b.allergies && <small className="bad"><AlertTriangle size={12} aria-hidden /> {b.allergies}</small>}</td><td>{hm(b.time)}{b.priority > 0 && <small><Tag tone="amber">Priority</Tag></small>}</td><td>{b.service}{(b.reason || b.doctor) && <small>{b.reason ?? b.doctor}</small>}</td><td>{b.status === 'arrived' ? <><Tag tone="blue">Waiting</Tag><small>{span(b.arrived_at)} so far</small></> : b.status === 'called' ? <Tag tone="green">With staff</Tag> : b.status === 'completed' ? <><Tag tone="grey">Completed</Tag><small>{clock(b.completed_at)}</small></> : <><Tag>Expected</Tag>{b.current_zone && <small>Now at {zoneById(b.current_zone)?.short}</small>}</>}</td><td className="end"><span className="row">{onOpen && b.status !== 'booked' && <Btn small kind="soft" onClick={() => onOpen(b)}>{b.status === 'called' ? 'Prescribe' : 'Open'}</Btn>}{canCall && b.status === 'arrived' && <Btn small busy={busy === `${b.id}`} onClick={() => step(b, 'called')}>Call in</Btn>}{canCall && b.status === 'called' && <Btn small kind="plain" busy={busy === `${b.id}`} onClick={() => step(b, 'completed')}>Complete</Btn>}</span></td></tr>)}</tbody></table></div></Panel>
}
