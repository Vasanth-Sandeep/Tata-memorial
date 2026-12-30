import { useRef, useState } from 'react'
import { Check, RotateCcw, UserPlus, Users as People } from 'lucide-react'
import { MODULES, ROLE_NAMES, roleName, STANDARD, tidy, usesPharmacy, type StaffRole } from '../../shared/modules.ts'
import { api, session, useData, type Any } from '../lib/api.ts'
import { Head } from '../ui/Shell.tsx'
import { Btn, cx, Dialog, Empty, Field, Input, Loading, SearchBox, Select, Tag, useAct } from '../ui/kit.tsx'
const same = (a: string[], b: string[]) => a.length === b.length && a.every(x => b.includes(x))
const count = (ids: string[]) => ids.length === MODULES.length ? 'all modules' : `${ids.length} of ${MODULES.length} modules`
const groupOf = (u: Any) => `${u.role}:${u.title ?? ''}`
const GROUPS = [...new Set(MODULES.map(m => m.group))]

/** Tick boxes for each module, in one card per group. */
function ModulePicker({ value, onChange, locked }: { value: string[]; onChange: (v: string[]) => void; locked?: string }) {
  const set = (ids: string[], on: boolean) => onChange(tidy(on ? [...value, ...ids] : value.filter(v => !ids.includes(v) || v === locked))), every = MODULES.map(m => m.id)
  return <div className="picker"><div className="row"><b>{count(value)[0].toUpperCase() + count(value).slice(1)} chosen</b><span className="grow" /><Btn small kind="plain" disabled={value.length === MODULES.length} onClick={() => set(every, true)}>Select all</Btn><Btn small kind="plain" disabled={value.every(v => v === locked)} onClick={() => set(every, false)}>Clear all</Btn></div>
    <div className="modgroups">{GROUPS.map(g => {
      const list = MODULES.filter(m => m.group === g), n = list.filter(m => value.includes(m.id)).length
      return <fieldset key={g}><legend className="sr">{g}</legend><header><b>{g}</b><label><span>{n} of {list.length}</span><input type="checkbox" aria-label={`All of ${g}`} checked={n === list.length} ref={el => { if (el) el.indeterminate = n > 0 && n < list.length }} onChange={() => set(list.map(m => m.id), n < list.length)} /></label></header>
        {list.map(m => <label key={m.id} className="mod"><input type="checkbox" checked={value.includes(m.id)} disabled={m.id === locked} onChange={e => set([m.id], e.target.checked)} /><span><b>{m.name}</b><small>{m.id === locked ? 'Always on for your own login' : m.about}</small></span></label>)}</fieldset>
    })}</div></div>
}
function PharmacySelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const pub = useData('/public')
  return <Field label="Works in which pharmacy?"><Select value={value} onChange={e => onChange(e.target.value)}><option value="">All pharmacies</option>{pub.data?.stores.map((s: Any) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
}
export function Users() {
  const { data, error, reload } = useData<Any[]>('/admin/users', ['access']), [q, setQ] = useState(''), [id, setId] = useState<number | null>(null), [draft, setDraft] = useState<string[] | null>(null), [shop, setShop] = useState<string | null>(null), [add, setAdd] = useState(false), { busy, act } = useAct(), detail = useRef<HTMLElement>(null)
  if (!data) return <Loading error={error} />
  const list = data.filter(u => `${u.name} ${u.username} ${roleName(u)} ${u.store ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())), u = data.find(x => x.id === id) ?? data[0], role = u.role as StaffRole, label = roleName(u), self = u.id === session.me!.id
  const value = draft ?? u.modules, store = shop ?? u.store_id ?? '', changed = !same(value, u.modules) || store !== (u.store_id ?? ''), peers = data.filter(x => groupOf(x) === groupOf(u)), std = tidy(STANDARD[role]), drop = () => { setDraft(null); setShop(null) }
  const pick = (n: number) => { if (n === u.id || (changed && !confirm(`Leave without saving the changes for ${u.name}?`))) return; setId(n); drop(); if (matchMedia('(max-width:960px)').matches) setTimeout(() => detail.current?.scrollIntoView({ behavior: 'smooth' }), 50) }
  const save = async (everyone: boolean) => {
    if (everyone && !confirm(`Give all ${peers.length} logins with the role ${label} exactly these ${value.length} modules?`)) return
    if (await act(everyone ? 'all' : 'save', () => api(`/admin/users/${u.id}/modules`, { modules: value, everyone, storeId: store }), everyone ? `Saved for all ${peers.length} ${label} logins` : `Saved for ${u.name}`)) { await reload(); drop() }
  }
  return <div className="stack"><Head title="Users and modules" sub="Create a login for any role, then choose what that person can open."><Btn icon={UserPlus} onClick={() => setAdd(true)}>Add user</Btn></Head>
    <div className="access"><section className="panel userlist"><SearchBox value={q} onChange={setQ} placeholder="Search users" />{list.length ? <ul>{list.map(x => <li key={x.id}><button aria-current={x.id === u.id || undefined} onClick={() => pick(x.id)}><b>{x.name}</b><small>{roleName(x)}, {x.active ? count(x.modules) : 'login turned off'}</small></button></li>)}</ul> : <Empty icon={People} title="No user found" />}</section>
      <section className="panel" ref={detail}><header><div><h2>{u.name} {!u.active && <Tag>Login turned off</Tag>}</h2><p className="muted">{[label, u.specialty, u.room].filter(Boolean).join(', ')}. Username <span className="mono">{u.username}</span></p></div>
        <div className="row">{!self && <Btn small kind="plain" busy={busy === 'on'} onClick={() => act('on', () => api(`/admin/users/${u.id}/active`, { active: !u.active }), u.active ? 'Login turned off' : 'Login turned on').then(reload)}>{u.active ? 'Turn login off' : 'Turn login on'}</Btn>}{peers.length > 1 && <Btn small kind="plain" disabled={!value.length} busy={busy === 'all'} onClick={() => save(true)}>Save for every {label.toLowerCase()}</Btn>}<Btn small icon={Check} disabled={!changed || !value.length} busy={busy === 'save'} onClick={() => save(false)}>Save</Btn></div></header>
        <div className="body stack"><ModulePicker value={value} onChange={setDraft} locked={self ? 'users' : undefined} />
          {usesPharmacy(value) && <div className="grid2"><PharmacySelect value={store} onChange={setShop} /></div>}
          <div className="modfoot"><p className={value.length ? 'muted' : 'bad'}>{value.length ? 'Changes reach an open login straight away.' : 'Choose at least one module.'}</p>{std.length > 0 && !same(value, std) && <Btn small kind="plain" icon={RotateCcw} onClick={() => setDraft(std)}>Standard for this role</Btn>}</div></div></section></div>
    {add && <AddUser users={data} close={() => setAdd(false)} done={async n => { await reload(); drop(); setQ(''); setId(n); setAdd(false) }} />}</div>
}
function AddUser({ users, close, done }: { users: Any[]; close: () => void; done: (id: number) => void }) {
  const [f, set] = useState<Any>({ pick: '', storeId: '' }), [mods, setMods] = useState<string[]>([]), { busy, act } = useAct(), on = (k: string) => ({ value: f[k] ?? '', onChange: (e: Any) => set({ ...f, [k]: e.target.value }) })
  // The list offers the built-in roles and every role created here before.
  const own = [...new Set(users.filter(u => u.title).map(u => u.title as string))].sort(), made = f.pick.startsWith('own:') ? f.pick.slice(4) : null, fresh = f.pick === 'new', role: StaffRole = fresh || made ? 'staff' : f.pick
  const choose = (pick: string) => { set({ ...f, pick }); if (pick.startsWith('own:')) setMods(users.find(u => u.title === pick.slice(4))!.modules); else if (pick in STANDARD) setMods(tidy(STANDARD[pick as StaffRole])); else setMods([]) }
  return <Dialog title="Add user" onClose={close} wide><form className="stack" autoComplete="off" onSubmit={async e => { e.preventDefault(); const r = await act('add', () => api('/admin/users', { name: f.name, username: f.username, password: f.password, role, title: made ?? f.title, storeId: f.storeId, specialty: f.specialty, room: f.room, modules: mods }), `Login created for ${f.name}`); if (r) done(r.id) }}>
    <div className="grid2"><Field label="Full name"><Input required autoFocus minLength={3} {...on('name')} /></Field>
      <Field label="Role"><Select required value={f.pick} onChange={e => choose(e.target.value)}><option value="">Choose a role</option><option value="new">Create a new role…</option>{own.length > 0 && <optgroup label="Your roles">{own.map(t => <option key={t} value={`own:${t}`}>{t}</option>)}</optgroup>}<optgroup label="Hospital roles">{Object.entries(ROLE_NAMES).filter(([k]) => k !== 'staff').map(([k, n]) => <option key={k} value={k}>{n}</option>)}</optgroup></Select></Field>
      {fresh && <Field label="New role name" wide hint="You can choose this role again for other users."><Input required autoFocus minLength={2} maxLength={40} placeholder="For example, Lab technician, Billing or Radiology" {...on('title')} /></Field>}
      {role === 'doctor' && <><Field label="Specialty"><Input {...on('specialty')} /></Field><Field label="Room"><Input {...on('room')} placeholder="Room 4" /></Field></>}
      <Field label="Username" hint="3 to 30 letters or numbers, no spaces"><Input required autoCapitalize="none" autoComplete="off" {...on('username')} /></Field><Field label="First password" hint="At least 8 characters"><Input required type="password" minLength={8} autoComplete="new-password" {...on('password')} /></Field></div>
    <div><h3>What can this person open?</h3><ModulePicker value={mods} onChange={setMods} /></div>
    {usesPharmacy(mods) && <div className="grid2"><PharmacySelect value={f.storeId} onChange={v => set({ ...f, storeId: v })} /></div>}
    <div className="modfoot"><p className={cx(mods.length ? 'muted' : 'bad')}>{mods.length ? 'You can change this at any time.' : 'Choose at least one module.'}</p><Btn type="submit" disabled={!mods.length} busy={!!busy}>Create login</Btn></div></form></Dialog>
}
