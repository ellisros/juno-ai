export interface AppEntry { name: string; id: string }

const FILLER = new Set(['windows', 'microsoft', 'app', 'application', 'the', 'my', 'program', 'open', 'launch', 'start'])
const words = (s: string): string[] => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean)
const core = (s: string): string[] => words(s).filter((w) => !FILLER.has(w))

export type Match = { kind: 'one'; app: AppEntry } | { kind: 'ambiguous'; options: AppEntry[] } | { kind: 'none'; suggestions: AppEntry[] }

/** Score how well an installed app's name fits what the user said. 0 = unrelated. */
export function scoreApp(query: string, appName: string): number {
  const q = query.toLowerCase().trim(), n = appName.toLowerCase().trim()
  if (q === n) return 100
  const qc = core(query), nc = core(appName)
  if (!qc.length) return 0
  if (qc.join(' ') === nc.join(' ')) return 95
  if (n.startsWith(q) || nc.join(' ').startsWith(qc.join(' '))) return 80
  const hit = qc.filter((w) => nc.some((x) => x === w || (w.length > 3 && (x.startsWith(w) || w.startsWith(x))))).length
  if (hit === qc.length) return 70 + Math.min(9, hit)
  if (n.includes(q) || q.includes(n)) return 60
  return hit > 0 ? 20 + (hit / qc.length) * 30 : 0
}

/** Pick the app to launch, or say why it is unclear. Never guesses between equally good matches. */
export function matchApp(query: string, apps: AppEntry[]): Match {
  const scored = apps.map((app) => ({ app, s: scoreApp(query, app.name) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || a.app.name.length - b.app.name.length)
  const best = scored[0]
  if (!best || best.s < 50) return { kind: 'none', suggestions: scored.slice(0, 5).map((x) => x.app) }
  const close = scored.filter((x) => x.s >= best.s - 5 && x.s >= 50)
  const names = new Set(close.map((x) => x.app.name.toLowerCase()))
  return names.size > 1 && best.s < 95 ? { kind: 'ambiguous', options: close.slice(0, 5).map((x) => x.app) } : { kind: 'one', app: best.app }
}
