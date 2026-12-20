import type { ReactNode } from 'react'

export const Row = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <div className="row">
    <div className="row-text"><div className="row-label">{label}</div>{hint && <div className="row-hint">{hint}</div>}</div>
    <div className="row-ctl">{children}</div>
  </div>
)
export const Toggle = ({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) => (
  <button className="toggle" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}><i /></button>
)
export const Select = <T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: [T, string][]; label: string }) => (
  <select className="field" aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)}>
    {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
  </select>
)
export const Slider = ({ value, min, max, step, onChange, label }: { value: number; min: number; max: number; step: number; onChange: (v: number) => void; label: string }) => (
  <span className="slider"><input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} /><b>{value}</b></span>
)
export const timeOf = (t: number) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
export const dayOf = (t: number) => {
  const d = new Date(t), n = new Date()
  const days = Math.round((+new Date(n.getFullYear(), n.getMonth(), n.getDate()) - +new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5)
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}
