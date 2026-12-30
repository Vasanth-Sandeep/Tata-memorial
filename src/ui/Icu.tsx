import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, EyeOff, Maximize2, Minus, Plus, RotateCcw } from 'lucide-react'
import { clock, type Any } from '../lib/api.ts'
import { cx } from './kit.tsx'
export interface V { hr: number; spo2: number; sys: number; dia: number; rr: number; temp: number }
const TAU = Math.PI * 2, bump = (p: number, c: number, w: number) => Math.exp(-(((p - c) / w) ** 2))
export const ecg = (p: number) => .12 * bump(p, .18, .025) - .14 * bump(p, .275, .01) + bump(p, .3, .011) - .26 * bump(p, .328, .012) + .26 * bump(p, .52, .045)
const pleth = (p: number) => bump(p, .3, .1) + .42 * bump(p, .55, .1)
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches
function useCanvas(draw: (c: CanvasRenderingContext2D, w: number, h: number, t: number) => void, fps = 30) {
  const ref = useRef<HTMLCanvasElement>(null), f = useRef(draw); f.current = draw
  useEffect(() => {
    const cv = ref.current!, c = cv.getContext('2d')!; let id = 0, last = 0, on = true
    const io = new IntersectionObserver(e => { on = e[0].isIntersecting }); io.observe(cv)
    const paint = (t: number) => { const r = Math.min(devicePixelRatio, 2), w = cv.clientWidth, h = cv.clientHeight; if (!w) return; if (cv.width !== Math.round(w * r)) { cv.width = Math.round(w * r); cv.height = Math.round(h * r) } c.setTransform(r, 0, 0, r, 0, 0); f.current(c, w, h, t / 1000) }
    const step = reduced() ? 1000 : 1000 / fps
    const loop = (t: number) => { id = requestAnimationFrame(loop); if (on && t - last >= step) { last = t; paint(t) } }
    id = requestAnimationFrame(loop); return () => { cancelAnimationFrame(id); io.disconnect() }
  }, [fps])
  return ref
}

/** Running beat and breath counters, so waves stay smooth when the measured rate changes. */
function usePhase(v: V) {
  const p = useRef({ h: 0, r: 0, t: -1 })
  return (t: number) => { const q = p.current, dt = q.t < 0 ? 0 : Math.min(.5, t - q.t); q.t = t; q.h += dt * v.hr / 60; q.r += dt * v.rr / 60; return q }
}
const wrap1 = (n: number) => ((n % 1) + 1) % 1

// ---------- simulated bedside camera ----------
const W = 960, H = 540
function rr(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string) { c.fillStyle = fill; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill() }
function scene(c: CanvasRenderingContext2D, t: number, bed: number, v: V, support: string, ph: { h: number; r: number }) {
  const g = c.createLinearGradient(0, 0, 0, 400); g.addColorStop(0, '#B9CEDC'); g.addColorStop(1, '#DCE8EF'); c.fillStyle = g; c.fillRect(0, 0, W, 400)
  const fl = c.createLinearGradient(0, 390, 0, H); fl.addColorStop(0, '#93AAB9'); fl.addColorStop(1, '#6D8798'); c.fillStyle = fl; c.fillRect(0, 392, W, H - 392)
  c.fillStyle = '#A9BFCD'; c.fillRect(0, 384, W, 9)
  // window with blinds
  const wx = bed % 2 ? 690 : 720; rr(c, wx, 48, 190, 158, 4, '#F2F8FB'); for (let i = 0; i < 13; i++) { c.fillStyle = i % 2 ? '#D3E3EC' : '#E6F0F5'; c.fillRect(wx + 8, 56 + i * 11, 174, 9) }
  // headwall with light, sockets and gas outlets
  rr(c, 60, 176, 560, 34, 6, '#F1F6F9'); rr(c, 76, 182, 300, 7, 3, '#FFF9E2'); for (let i = 0; i < 6; i++) { rr(c, 400 + i * 34, 183, 20, 20, 3, ['#C8D8E2', '#C8D8E2', '#5FA98C', '#E2C25A', '#7FA8C9', '#C8D8E2'][i]) }
  rr(c, 78, 126, 62, 34, 5, '#0170B9'); c.fillStyle = '#fff'; c.font = '700 18px "Atkinson Hyperlegible Next Variable",sans-serif'; c.fillText(`Bed ${bed}`, 86, 149)
  // light on the floor under the bed
  c.fillStyle = 'rgba(20,45,65,.28)'; c.beginPath(); c.ellipse(440, 482, 330, 22, 0, 0, TAU); c.fill()
  // bed frame
  rr(c, 180, 398, 530, 16, 6, '#738C9C'); rr(c, 250, 412, 14, 56, 3, '#5F7989'); rr(c, 630, 412, 14, 56, 3, '#5F7989'); rr(c, 230, 428, 436, 9, 4, '#5F7989')
  for (const x of [257, 637]) { c.fillStyle = '#35505F'; c.beginPath(); c.arc(x, 474, 11, 0, TAU); c.fill(); c.fillStyle = '#9DB3C0'; c.beginPath(); c.arc(x, 474, 4, 0, TAU); c.fill() }
  rr(c, 152, 268, 16, 150, 7, '#E8F0F4'); rr(c, 712, 330, 16, 88, 7, '#E8F0F4')
  // raised mattress
  c.fillStyle = '#F6FAFC'; c.beginPath(); c.moveTo(172, 306); c.quadraticCurveTo(172, 292, 188, 292); c.lineTo(360, 364); c.lineTo(704, 364); c.quadraticCurveTo(714, 364, 714, 376); c.lineTo(714, 400); c.lineTo(182, 400); c.quadraticCurveTo(172, 400, 172, 388); c.fill()
  c.save(); c.translate(222, 294); c.rotate(.4); rr(c, -52, -22, 116, 36, 16, '#FFFFFF'); c.restore()
  // the patient: calm, stylised, breathing at the measured rate
  const br = Math.sin(ph.r * TAU) * 4.2
  c.fillStyle = ['#C68E6A', '#B57B58', '#D0A07C', '#A46C4B'][bed % 4]; c.beginPath(); c.ellipse(238, 262 - br * .15, 25, 29, .35, 0, TAU); c.fill(); c.beginPath(); c.ellipse(247, 285, 12, 11, .5, 0, TAU); c.fill()
  c.fillStyle = bed % 3 ? '#4A4F57' : '#C9CDD1'; c.beginPath(); c.ellipse(228, 250 - br * .15, 26, 22, .1, Math.PI * .82, Math.PI * 1.98); c.fill()
  c.strokeStyle = 'rgba(60,35,25,.6)'; c.lineWidth = 2; c.beginPath(); c.arc(251, 258 - br * .15, 4, .1, Math.PI - .3); c.stroke()
  const bl = c.createLinearGradient(0, 270, 0, 400); bl.addColorStop(0, '#6FB1DB'); bl.addColorStop(1, '#3E86B8'); c.fillStyle = bl
  c.beginPath(); c.moveTo(262, 304); c.bezierCurveTo(300, 278 - br, 350, 290 - br * 1.5, 396, 322 - br * .6); c.bezierCurveTo(470, 336, 540, 318, 604, 334); c.bezierCurveTo(640, 318, 676, 318, 690, 346); c.lineTo(704, 392); c.lineTo(330, 392); c.closePath(); c.fill()
  c.strokeStyle = 'rgba(255,255,255,.3)'; c.lineWidth = 2; for (let i = 0; i < 4; i++) { c.beginPath(); c.moveTo(390 + i * 72, 330 + i % 2 * 6); c.quadraticCurveTo(410 + i * 72, 360, 392 + i * 78, 388); c.stroke() }
  c.fillStyle = '#F4F9FC'; c.beginPath(); c.moveTo(258, 306); c.bezierCurveTo(296, 278 - br, 330, 282 - br * 1.4, 356, 296 - br); c.lineTo(340, 316 - br); c.bezierCurveTo(316, 302 - br, 296, 304 - br, 276, 322); c.closePath(); c.fill()
  // side rail
  c.strokeStyle = '#EAF2F6'; c.lineWidth = 7; c.beginPath(); c.roundRect(400, 350, 190, 46, 10); c.stroke(); c.lineWidth = 4; for (const x of [440, 495, 550]) { c.beginPath(); c.moveTo(x, 352); c.lineTo(x, 394); c.stroke() }
  // drip stand
  const ix = 776; c.strokeStyle = '#7D95A4'; c.lineWidth = 5; c.beginPath(); c.moveTo(ix, 112); c.lineTo(ix, 470); c.moveTo(ix - 34, 476); c.lineTo(ix, 462); c.lineTo(ix + 34, 476); c.moveTo(ix - 28, 118); c.lineTo(ix + 28, 118); c.stroke()
  rr(c, ix - 42, 126, 32, 60, 8, 'rgba(255,255,255,.85)'); rr(c, ix - 39, 146, 26, 37, 6, 'rgba(120,190,225,.65)'); rr(c, ix - 30, 192, 9, 20, 3, 'rgba(255,255,255,.8)')
  const dp = (t * 1.1) % 1; c.fillStyle = '#4C9CC9'; c.beginPath(); c.arc(ix - 25.5, 193 + dp * 15, 2.2, 0, TAU); c.fill()
  c.strokeStyle = 'rgba(240,248,252,.9)'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(ix - 25, 212); c.bezierCurveTo(ix - 40, 330, 640, 280, 520, 330); c.stroke()
  rr(c, ix - 22, 246, 48, 66, 6, '#E9F1F5'); rr(c, ix - 15, 254, 34, 20, 2, '#12405C'); c.fillStyle = '#7FE0B5'; c.font = '600 12px monospace'; c.fillText('60.0', ix - 13, 268)
  // breathing support
  if (/vent/i.test(support)) { rr(c, 34, 292, 92, 150, 8, '#E9F1F5'); rr(c, 44, 302, 72, 52, 4, '#0B2A3F'); c.strokeStyle = '#69C8EE'; c.lineWidth = 2; c.beginPath(); for (let i = 0; i <= 64; i++) { const p = wrap1((i / 64) * 2 + ph.r); c.lineTo(48 + i, 344 - (p < .4 ? Math.sin(p / .4 * Math.PI) * 30 : 0)) } c.stroke(); rr(c, 48, 442, 10, 32, 2, '#5F7989'); rr(c, 102, 442, 10, 32, 2, '#5F7989'); c.strokeStyle = '#C5DCE8'; c.lineWidth = 8; c.beginPath(); c.moveTo(118, 366); c.bezierCurveTo(160, 380, 190, 230, 252, 268); c.stroke() }
  else if (/oxygen/i.test(support)) { c.strokeStyle = '#8FD0AE'; c.lineWidth = 3; c.beginPath(); c.moveTo(474, 200); c.bezierCurveTo(440, 262, 330, 226, 258, 266 - br * .15); c.stroke() }
  // bedside monitor on its arm
  c.strokeStyle = '#8CA3B1'; c.lineWidth = 8; c.beginPath(); c.moveTo(566, 192); c.lineTo(566, 140); c.stroke(); rr(c, 440, 36, 210, 126, 9, '#2B4353'); rr(c, 448, 44, 194, 110, 4, '#061824')
  const wave = (y: number, col: string, fn: (p: number) => number, hz: number, amp: number, at: number) => { c.strokeStyle = col; c.lineWidth = 1.8; c.beginPath(); for (let x = 0; x <= 122; x += 1) c.lineTo(453 + x, y - fn(wrap1((x / 122) * 2.6 * hz + at)) * amp); c.stroke() }
  wave(78, '#6FE3A6', ecg, v.hr / 60, 24, ph.h); wave(112, '#69C8EE', pleth, v.hr / 60, 18, ph.h); wave(145, '#F0D268', p => .5 - .5 * Math.cos(p * TAU), v.rr / 60, 14, ph.r)
  c.font = '700 25px "Atkinson Hyperlegible Next Variable",sans-serif'; c.fillStyle = '#6FE3A6'; c.fillText(String(v.hr), 588, 76); c.fillStyle = '#69C8EE'; c.fillText(String(v.spo2), 588, 110); c.fillStyle = '#F0D268'; c.fillText(String(v.rr), 588, 144)
}
export function Camera({ bed, vitals, support, paused, small, controls }: { bed: number; vitals: V; support?: string | null; paused?: boolean; small?: boolean; controls?: boolean }) {
  const [pan, setPan] = useState({ x: 0, y: 0, z: 1 }), cur = useRef({ x: 0, y: 0, z: 1 }), wrap = useRef<HTMLDivElement>(null), phase = usePhase(vitals)
  const ref = useCanvas((c, w, h, t) => {
    const p = cur.current; for (const k of ['x', 'y', 'z'] as const) p[k] += (pan[k] - p[k]) * .16
    const s = Math.max(w / W, h / H) * p.z; c.save(); c.translate(w / 2, h / 2); c.scale(s, s); c.translate(-W / 2 - p.x, -H / 2 - p.y); scene(c, t + bed * 3.7, bed, vitals, support ?? '', phase(t)); c.restore()
    c.fillStyle = 'rgba(8,36,63,.07)'; c.fillRect(0, 0, w, h); const g = c.createRadialGradient(w / 2, h / 2, h * .45, w / 2, h / 2, w * .72); g.addColorStop(0, 'rgba(4,20,35,0)'); g.addColorStop(1, 'rgba(4,20,35,.42)'); c.fillStyle = g; c.fillRect(0, 0, w, h)
    if (!small) { c.fillStyle = 'rgba(255,255,255,.05)'; for (let i = 0; i < 90; i++) c.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5) }
  }, small ? 8 : 30)
  const move = (dx: number, dy: number, dz = 0) => setPan(p => { const z = Math.min(3, Math.max(1, p.z + dz)), mx = W / 2 * (1 - 1 / z), my = H / 2 * (1 - 1 / z); return { z, x: Math.min(mx, Math.max(-mx, p.x + dx / z)), y: Math.min(my, Math.max(-my, p.y + dy / z)) } })
  const [now, tick] = useState(() => new Date()); useEffect(() => { if (small) return; const i = setInterval(() => tick(new Date()), 1000); return () => clearInterval(i) }, [small])
  return <div className={cx('camera', small && 'small')} ref={wrap}>
    {paused ? <div className="cam-off"><EyeOff size={small ? 20 : 34} aria-hidden /><b>Camera paused</b>{!small && <p>The care team has paused the view for the patient’s privacy. Readings continue below.</p>}</div>
      : <><canvas ref={ref} role="img" aria-label={`Simulated camera view of ICU bed ${bed}`} />
        {!small && <div className="cam-top"><span className="live"><i />Live</span><span>ICU bed {bed}</span><span>{now.toLocaleTimeString('en-IN', { hour12: false })}</span><span className="sim">Simulated feed</span></div>}
        {controls && <div className="ptz" role="group" aria-label="Camera controls">
          <button aria-label="Tilt up" className="u" onClick={() => move(0, -90)}><ChevronUp size={20} /></button><button aria-label="Pan left" className="l" onClick={() => move(-130, 0)}><ChevronLeft size={20} /></button><button aria-label="Reset view" className="c" onClick={() => setPan({ x: 0, y: 0, z: 1 })}><RotateCcw size={16} /></button><button aria-label="Pan right" className="r" onClick={() => move(130, 0)}><ChevronRight size={20} /></button><button aria-label="Tilt down" className="d" onClick={() => move(0, 90)}><ChevronDown size={20} /></button></div>}
        {!small && <div className="zoom">{controls && <><button aria-label="Zoom in" onClick={() => move(0, 0, .5)}><Plus size={19} /></button><button aria-label="Zoom out" onClick={() => move(0, 0, -.5)}><Minus size={19} /></button></>}<button aria-label="Full screen" onClick={() => document.fullscreenElement ? document.exitFullscreen() : wrap.current?.requestFullscreen()}><Maximize2 size={17} /></button></div>}</>}
  </div>
}

// ---------- bedside monitor ----------
export function Monitor({ v, level, simple }: { v: V; level: string; simple?: boolean }) {
  const phase = usePhase(v)
  const ref = useCanvas((c, w, h, t) => {
    const ph = phase(t); c.clearRect(0, 0, w, h); const rows = 3, rh = h / rows, secs = Math.max(3, w / 130)
    const row = (i: number, col: string, fn: (p: number) => number, hz: number, amp: number, base: number, at: number) => {
      const head = (t % secs) / secs * w; c.lineWidth = 2; c.strokeStyle = col; c.lineJoin = 'round'; c.beginPath(); let up = true
      for (let x = 0; x < w; x += 1.5) { const behind = x <= head, gap = x > head && x < head + 22; if (gap) { up = true; continue } const ago = behind ? (head - x) / w * secs : secs - (x - head) / w * secs; const y = rh * i + rh * base - fn(wrap1(at - ago * hz)) * rh * amp; up ? c.moveTo(x, y) : c.lineTo(x, y); up = false } c.stroke()
    }
    row(0, '#6FE3A6', ecg, v.hr / 60, .62, .76, ph.h); row(1, '#69C8EE', pleth, v.hr / 60, .55, .8, ph.h); row(2, '#F0D268', p => .5 - .5 * Math.cos(p * TAU), v.rr / 60, .5, .78, ph.r)
  })
  const cell = (k: string, name: string, val: string | number, unit: string) => <div className={`mv ${k}`}><span>{name}</span><b>{val}</b><small>{unit}</small></div>
  return <div className={cx('monitor', level)}><canvas ref={ref} aria-hidden /><div className="mvs">{cell('hr', 'Heart rate', v.hr, 'bpm')}{cell('ox', simple ? 'Oxygen' : 'SpO2', v.spo2, '%')}{cell('br', 'Breathing', v.rr, 'per min')}{cell('bp', 'Blood pressure', `${v.sys}/${v.dia}`, 'mmHg')}{cell('te', 'Temperature', v.temp.toFixed(1), '°C')}</div></div>
}

// ---------- trends: one measure per chart, with its alarm limits ----------
export function Trend({ data, k, name, unit, limits }: { data: Any[]; k: keyof V; name: string; unit: string; limits?: [number, number] }) {
  const [at, setAt] = useState<number | null>(null), w = 420, h = 120, L = 34, B = 20
  if (data.length < 2) return null
  const vals = data.map(d => d[k] as number), pad = k === 'temp' ? .4 : 4
  let lo = Math.min(...vals) - pad, hi = Math.max(...vals) + pad
  if (k === 'spo2') hi = Math.min(100, hi)
  const x = (i: number) => L + i / (data.length - 1) * (w - L - 8), y = (v: number) => 6 + (hi - v) / (hi - lo) * (h - B - 6)
  const i = at ?? data.length - 1, cur = data[i], fmt = (n: number) => k === 'temp' ? n.toFixed(1) : String(Math.round(n))
  return <figure className="trend"><figcaption><b>{name}</b><span><strong>{fmt(cur[k])}</strong> {unit} at {clock(cur.at)}</span></figcaption>
    <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`${name} over the last 15 minutes, now ${fmt(vals.at(-1)!)} ${unit}`} onPointerMove={e => { const r = e.currentTarget.getBoundingClientRect(); setAt(Math.min(data.length - 1, Math.max(0, Math.round(((e.clientX - r.left) / r.width * w - L) / (w - L - 8) * (data.length - 1))))) }} onPointerLeave={() => setAt(null)}>
      {[lo, (lo + hi) / 2, hi].map((v, j) => <g key={j}><path d={`M${L} ${y(v)}H${w - 8}`} stroke="#E1EBF3" /><text x={L - 6} y={y(v) + 4} textAnchor="end" className="axis">{fmt(v)}</text></g>)}
      {limits?.map((v, j) => v > lo && v < hi && <g key={'l' + j}><path d={`M${L} ${y(v)}H${w - 8}`} stroke="#C2410C" strokeDasharray="4 4" /><text x={w - 10} y={y(v) - 4} textAnchor="end" className="axis">Limit {v}</text></g>)}
      <path d={data.map((d, j) => `${j ? 'L' : 'M'}${x(j).toFixed(1)} ${y(d[k]).toFixed(1)}`).join('')} fill="none" stroke="#0170B9" strokeWidth="2" strokeLinejoin="round" />
      <text x={L} y={h - 4} className="axis">{clock(data[0].at)}</text><text x={w - 8} y={h - 4} textAnchor="end" className="axis">{clock(data.at(-1)!.at)}</text>
      {at !== null && <path d={`M${x(i)} 6V${h - B}`} stroke="#6B8499" />}<circle cx={x(i)} cy={y(cur[k])} r="4.500" fill="#0170B9" stroke="#fff" strokeWidth="2" />
    </svg></figure>
}
