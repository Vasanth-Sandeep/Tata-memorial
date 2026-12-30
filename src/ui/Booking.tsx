import { useState } from 'react'
import { zoneById } from '../../shared/map.ts'
import { api, dayShort, hm, localDay, rupees, useData, type Any } from '../lib/api.ts'
import { ZICON } from './FloorMap.tsx'
import { Btn, cx, Empty, Field, Input, Loading, Note, useAct } from './kit.tsx'
const GROUPS = [['consult', 'See a doctor'], ['test', 'Tests and scans'], ['treatment', 'Treatment'], ['admission', 'Admission']]
/** One booking form, used by patients and by reception. */
export function BookingForm({ url, onDone, staff }: { url: string; onDone: (b: Any) => void; staff?: boolean }) {
  const { data: pub, error } = useData('/public'), [kind, setKind] = useState('consult'), [svc, setSvc] = useState('OPD'), [doc, setDoc] = useState<number | null>(null), [date, setDate] = useState(localDay()), [time, setTime] = useState(''), [reason, setReason] = useState(''), [prio, setPrio] = useState(false), { busy, act } = useAct()
  const s = pub?.services.find((x: Any) => x.id === svc), ready = s && (s.kind !== 'consult' || doc)
  const sl = useData<Any[]>(ready ? `/slots?service=${svc}&date=${date}${doc && s.kind === 'consult' ? `&doctor=${doc}` : ''}` : null, ['bookings'])
  if (!pub) return <Loading error={error} />
  const pick = (k: string) => { setKind(k); setSvc(pub.services.find((x: Any) => x.kind === k).id); setTime('') }
  const go = () => act('book', async () => { const r = await api(url, { serviceId: svc, doctorId: doc, date, time, reason, priority: prio }); onDone({ ...r, service: s, date, time, doctor: pub.doctors.find((d: Any) => d.id === doc) }) }, 'Booking confirmed').then(() => sl.reload())
  const parts: [string, (h: number) => boolean][] = [['Morning', h => h < 12], ['Afternoon', h => h >= 12 && h < 17], ['Evening', h => h >= 17]]
  return <div className="booking">
    <div className="choices" role="group" aria-label="Type of visit">{GROUPS.map(([k, n]) => <button type="button" key={k} aria-pressed={kind === k} onClick={() => pick(k)}>{n}</button>)}</div>
    {kind === 'consult' ? <div className="options">{pub.doctors.map((d: Any) => <button type="button" key={d.id} aria-pressed={doc === d.id} onClick={() => { setDoc(d.id); setTime('') }}><span className="av" aria-hidden>{d.name.replace('Dr. ', '').split(' ').map((x: string) => x[0]).join('')}</span><span><b>{d.name}</b><small>{d.specialty}{d.room && `, ${d.room}`}</small></span></button>)}</div>
      : <div className="options">{pub.services.filter((x: Any) => x.kind === kind).map((x: Any) => { const I = ZICON[x.zone_id]; return <button type="button" key={x.id} aria-pressed={svc === x.id} onClick={() => { setSvc(x.id); setTime('') }}><span className="av" aria-hidden><I size={19} /></span><span><b>{x.name}</b><small>{rupees(x.price * 100)}, about {x.minutes} min</small></span></button> })}</div>}
    {s?.prep && ready && <Note title="Before you come">{s.prep}</Note>}
    <div><h3>Date</h3><div className="days">{Array.from({ length: 7 }, (_, i) => localDay(i)).map((d, i) => <button type="button" key={d} aria-pressed={d === date} onClick={() => { setDate(d); setTime('') }}><small>{i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : dayShort(d).split(',')[0]}</small><b>{Number(d.slice(8))}</b></button>)}<Input type="date" aria-label="Another date" min={localDay()} max={localDay(90)} value={date} onChange={e => { if (e.target.value) { setDate(e.target.value); setTime('') } }} /></div></div>
    <div><h3>Time</h3>{!ready ? <p className="muted">Choose a doctor to see free times.</p> : !sl.data ? <Loading error={sl.error} /> : !sl.data.some(x => x.free) ? <Empty title="No free times on this day">Try another date{kind === 'consult' && ' or doctor'}.</Empty> : parts.map(([n, f]) => { const xs = sl.data!.filter(x => f(Number(x.time.slice(0, 2)))); return xs.length > 0 && <div className="slotrow" key={n}><span>{n}</span><div className="slots">{xs.map(x => <button type="button" key={x.time} disabled={!x.free} aria-pressed={time === x.time} onClick={() => setTime(x.time)}>{hm(x.time)}</button>)}</div></div> })}</div>
    <Field label="Reason for the visit (optional)" wide><Input value={reason} maxLength={300} onChange={e => setReason(e.target.value)} placeholder="For example, follow-up after treatment" /></Field>
    {staff && <label className="check"><input type="checkbox" checked={prio} onChange={e => setPrio(e.target.checked)} /><span>Priority patient. Moves ahead in the queue on arrival.</span></label>}
    <div className={cx('confirm', !time && 'off')}><div>{time && s ? <><b>{s.kind === 'consult' ? pub.doctors.find((d: Any) => d.id === doc)?.name : s.name}</b><span>{dayShort(date)} at {hm(time)}, {zoneById(s.zone_id)?.name}</span></> : <span>Choose a time to continue</span>}</div><Btn disabled={!time} busy={busy === 'book'} onClick={go}>Confirm booking</Btn></div>
  </div>
}
