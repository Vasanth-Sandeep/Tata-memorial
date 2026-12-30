import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, Check } from 'lucide-react'
import { api, localDay, session, type Any } from '../lib/api.ts'
import { BookingForm } from '../ui/Booking.tsx'
import { Btn, cx, Field, Input, Note, Panel, Select, useAct } from '../ui/kit.tsx'
export const Steps = ({ at, names }: { at: number; names: string[] }) => <ol className="steps">{names.map((n, i) => <li key={n} className={cx(i < at && 'done', i === at && 'now')} aria-current={i === at ? 'step' : undefined}><i>{i < at ? <Check size={15} /> : i + 1}</i>{n}</li>)}</ol>
export function PatientForm({ onDone, staff }: { onDone: (p: Any) => void; staff?: boolean }) {
  const [f, set] = useState<Any>({ name: '', dob: '', sex: '', phone: '', blood_group: '', address: '', emergency_name: '', emergency_phone: '', allergies: '', consent: false }), { busy, act } = useAct()
  const on = (k: string) => ({ value: f[k], onChange: (e: Any) => set((x: Any) => ({ ...x, [k]: e.target.value })) })
  return <form className="grid2" onSubmit={async (e: FormEvent) => { e.preventDefault(); const r = await act('r', () => api('/register', f), 'Registration complete'); if (r) onDone({ ...r, phone: f.phone }) }}>
    <Field label="Full name" wide><Input required minLength={3} autoComplete={staff ? 'off' : 'name'} {...on('name')} placeholder="As written on the ID" /></Field>
    <Field label="Date of birth"><Input required type="date" max={localDay()} min="1900-01-01" {...on('dob')} /></Field>
    <Field label="Sex"><Select required {...on('sex')}><option value="">Choose</option><option>Female</option><option>Male</option><option>Other</option></Select></Field>
    <Field label="Mobile number"><Input required type="tel" inputMode="numeric" autoComplete={staff ? 'off' : 'tel-national'} {...on('phone')} placeholder="10 digits" /></Field>
    <Field label="Blood group (optional)"><Select {...on('blood_group')}><option value="">Not known</option>{['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map(x => <option key={x}>{x}</option>)}</Select></Field>
    <Field label="Allergies (optional)" wide hint="Doctors and pharmacists see this before giving medicine."><Input {...on('allergies')} placeholder="For example, penicillin" /></Field>
    <Field label="Address (optional)" wide><Input autoComplete={staff ? 'off' : 'street-address'} {...on('address')} /></Field>
    <Field label="Emergency contact (optional)"><Input autoComplete="off" {...on('emergency_name')} placeholder="Name" /></Field>
    <Field label="Emergency mobile (optional)"><Input type="tel" autoComplete="off" {...on('emergency_phone')} /></Field>
    <label className="check wide"><input type="checkbox" required checked={f.consent} onChange={e => set({ ...f, consent: e.target.checked })} /><span>{staff ? 'The patient agrees' : 'I agree'} that the hospital may store these details and track the wristband’s location inside the building during the visit.</span></label>
    <div className="wide"><Btn type="submit" busy={!!busy}>Register and continue</Btn></div>
  </form>
}
export const Slip = ({ p }: { p: Any }) => <div className="slip"><div><span>Hospital ID</span><b>{p.uhid}</b></div><div><span>Sign-in PIN</span><b>{p.pin}</b></div><p>Write down the PIN or print this page. It is shown only once.</p></div>
export function SelfRegister() {
  const nav = useNavigate(), [p, setP] = useState<Any>(null)
  return <div className="solo"><header><Link to="/" aria-label="DvAIc sign-in page"><img src="/dvaic.png" alt="DvAIc" /></Link><Link to="/" className="back"><ArrowLeft size={17} aria-hidden />Back to sign in</Link></header>
    <h1>{p ? `Welcome, ${p.name.split(' ')[0]}` : 'Register as a new patient'}</h1><Steps at={p ? 1 : 0} names={['Your details', 'Book a visit', 'Wristband at reception']} />
    {!p ? <Panel><PatientForm onDone={r => { session.open(r.session); setP(r) }} /></Panel> : <><Slip p={p} /><Panel title="Book a test or appointment"><BookingForm url="/my/bookings" onDone={() => nav('/patient')} /></Panel><Note>When you reach the hospital, go to reception to get your wristband. <Link to="/patient">Skip booking for now</Link></Note></>}
  </div>
}
