import { useEffect, useRef, useState, type ReactNode, type ButtonHTMLAttributes, type InputHTMLAttributes, type SelectHTMLAttributes } from 'react'
import { AlertTriangle, CheckCircle2, Info, Search, X, XCircle, type LucideIcon } from 'lucide-react'
export type Tone = 'blue' | 'green' | 'amber' | 'red' | 'grey'
export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ')

export function Btn({ kind = 'primary', small, icon: I, busy, children, className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'primary' | 'plain' | 'soft' | 'danger'; small?: boolean; icon?: LucideIcon; busy?: boolean }) {
  return <button type="button" {...p} disabled={p.disabled || busy} aria-busy={busy || undefined} className={cx('btn', kind, small && 'small', className)}>{I && <I size={small ? 15 : 18} aria-hidden />}{children}</button>
}
export const Tag = ({ tone = 'grey', children, icon: I }: { tone?: Tone; children: ReactNode; icon?: LucideIcon }) => <span className={`tag ${tone}`}>{I && <I size={13} aria-hidden />}{children}</span>
export function Panel({ title, side, children, flush, className }: { title?: ReactNode; side?: ReactNode; children: ReactNode; flush?: boolean; className?: string }) {
  return <section className={cx('panel', flush && 'flush', className)}>{(title || side) && <header><h2>{title}</h2><div className="row">{side}</div></header>}<div className="body">{children}</div></section>
}
export const Field = ({ label, hint, children, wide }: { label: string; hint?: string; children: ReactNode; wide?: boolean }) => <label className={cx('field', wide && 'wide')}><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx('input', p.className)} />
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx('input', p.className)} />
export const SearchBox = ({ value, onChange, placeholder, autoFocus }: { value: string; onChange: (v: string) => void; placeholder: string; autoFocus?: boolean }) => <div className="search"><Search size={17} aria-hidden /><input aria-label={placeholder} value={value} autoFocus={autoFocus} onChange={e => onChange(e.target.value)} placeholder={placeholder} /></div>
export const Empty = ({ icon: I = Info, title, children }: { icon?: LucideIcon; title: string; children?: ReactNode }) => <div className="empty"><I size={26} aria-hidden /><b>{title}</b>{children && <p>{children}</p>}</div>
export const Loading = ({ error }: { error?: string }) => error ? <Empty icon={XCircle} title="This could not be loaded">{error}</Empty> : <div className="loading" role="status" aria-label="Loading"><i /><i /><i /></div>
export const Stat = ({ label, value, note, tone }: { label: string; value: ReactNode; note?: ReactNode; tone?: Tone }) => <div className={cx('stat', tone)}><span>{label}</span><b>{value}</b>{note && <small>{note}</small>}</div>
export function Tabs<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { id: T; name: string; count?: number }[]; label: string }) {
  return <div className="tabs" role="group" aria-label={label}>{options.map(o => <button key={o.id} type="button" aria-pressed={o.id === value} onClick={() => onChange(o.id)}>{o.name}{!!o.count && <em>{o.count}</em>}</button>)}</div>
}
export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const r = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = r.current!; if (!d.open) d.showModal(); return () => d.close() }, [])
  return <dialog ref={r} className={cx(wide && 'wide')} aria-label={title} onCancel={e => { e.preventDefault(); onClose() }} onMouseDown={e => { if (e.target === r.current) onClose() }}>
    <div className="sheet"><header><h2>{title}</h2><button className="icon" type="button" aria-label="Close" onClick={onClose}><X size={20} /></button></header>{children}</div></dialog>
}
const ICON = { success: CheckCircle2, danger: AlertTriangle, warning: AlertTriangle, info: Info }
type Level = keyof typeof ICON
export const Note = ({ level = 'info', title, children }: { level?: Level; title?: string; children?: ReactNode }) => { const I = ICON[level]; return <div className={`note ${level}`} role={level === 'danger' ? 'alert' : undefined}><I size={19} aria-hidden /><div>{title && <b>{title}</b>}{children && <div>{children}</div>}</div></div> }

// ---------- short messages ----------
interface T { id: number; level: Level; title: string; body?: string }
let push: (t: Omit<T, 'id'>) => void = () => {}
export const toast = (level: Level, title: string, body?: string) => push({ level, title, body })
export function Toasts() {
  const [ts, set] = useState<T[]>([]), n = useRef(0), box = useRef<HTMLDivElement>(null), last = ts.at(-1)?.id
  // Re-opening the popover lifts messages above any open dialog.
  useEffect(() => { const b = box.current; if (!b?.showPopover) return; if (b.matches(':popover-open')) b.hidePopover(); if (last) b.showPopover() }, [last])
  push = t => { const id = ++n.current; set(x => [...x.slice(-2), { ...t, id }]); setTimeout(() => set(x => x.filter(y => y.id !== id)), t.level === 'danger' ? 9000 : 5000) }
  return <div ref={box} popover="manual" className="toasts" role="status" aria-live="polite">{ts.map(t => { const I = ICON[t.level]; return <div key={t.id} className={`toast ${t.level}`}><I size={20} aria-hidden /><div><b>{t.title}</b>{t.body && <p>{t.body}</p>}</div><button className="icon" aria-label="Dismiss" onClick={() => set(x => x.filter(y => y.id !== t.id))}><X size={16} /></button></div> })}</div>
}
/** Runs an action, blocks double clicks and shows the outcome. */
export function useAct() {
  const [busy, set] = useState<string | null>(null), lock = useRef(false)
  const act = async <R,>(key: string, fn: () => Promise<R>, done?: string): Promise<R | undefined> => {
    if (lock.current) return; lock.current = true; set(key)
    try { const r = await fn(); if (done) toast('success', done); return r } catch (e) { toast('danger', (e as Error).message) } finally { lock.current = false; set(null) }
  }
  return { busy, act }
}
