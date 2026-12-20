import { createSocket } from 'node:dgram'
import { networkInterfaces } from 'node:os'

export interface Change { on?: boolean; brightness?: number; rgb?: [number, number, number]; kelvin?: number; flash?: boolean }

const NAMED: Record<string, string> = {
  red: '#ff2020', orange: '#ff8a00', yellow: '#ffd800', green: '#20e050', teal: '#00c8a0', cyan: '#00e5ff', blue: '#2060ff',
  purple: '#8a2be2', violet: '#8a2be2', pink: '#ff4fa0', magenta: '#ff00c8', white: '#ffffff'
}
const WARMTH: Record<string, number> = { candle: 2000, warm: 2700, 'warm white': 2700, neutral: 4000, daylight: 5500, cool: 6000, 'cool white': 6000 }

/** "red", "#ff8800" or "warm" → either a colour or a white temperature. */
export function parseColor(input: string): { rgb?: [number, number, number]; kelvin?: number } {
  const s = input.trim().toLowerCase()
  if (WARMTH[s]) return { kelvin: WARMTH[s] }
  const k = /^(\d{4})\s*k$/.exec(s)
  if (k) return { kelvin: Math.max(2000, Math.min(6500, Number(k[1]))) }
  const hex = /^#?([0-9a-f]{6})$/.exec(NAMED[s] ?? s)
  if (!hex) throw new Error(`I don't know the colour “${input}”. Use a basic colour name, a hex code like #ff8800, "warm", "cool" or a temperature like 3000K.`)
  const n = parseInt(hex[1], 16)
  return { rgb: [(n >> 16) & 255, (n >> 8) & 255, n & 255] }
}

export function rgbToHsv([r, g, b]: [number, number, number]): { h: number; s: number; v: number } {
  const x = [r, g, b].map((c) => c / 255), max = Math.max(...x), min = Math.min(...x), d = max - min
  const h = d === 0 ? 0 : max === x[0] ? ((x[1] - x[2]) / d + 6) % 6 : max === x[1] ? (x[2] - x[0]) / d + 2 : (x[0] - x[1]) / d + 4
  return { h: h * 60, s: max === 0 ? 0 : d / max, v: max }
}

/** Matches "all", an exact name/alias, or any name containing every word asked for. */
export function matchLights<T extends { id: string; name: string }>(target: string, lights: T[]): T[] {
  const t = target.trim().toLowerCase()
  if (!t || t === 'all' || t === 'everything' || t === 'all lights') return lights
  const exact = lights.filter((l) => l.name.toLowerCase() === t || l.id.toLowerCase() === t)
  if (exact.length) return exact
  const words = t.replace(/\b(the|light|lights|lamp)\b/g, ' ').split(/\s+/).filter(Boolean)
  return words.length ? lights.filter((l) => words.every((w) => l.name.toLowerCase().includes(w))) : []
}

/** WiZ bulbs speak small JSON datagrams on UDP 38899. */
export function wizPilot(c: Change): Record<string, unknown> {
  const p: Record<string, unknown> = {}
  if (c.on !== undefined) p.state = c.on
  if (c.brightness !== undefined) p.dimming = Math.max(10, Math.min(100, Math.round(c.brightness)))
  if (c.rgb) { [p.r, p.g, p.b] = c.rgb }
  if (c.kelvin) p.temp = Math.max(2200, Math.min(6500, c.kelvin))
  return p
}

export function udpRequest(host: string, port: number, msg: object, wait = 1500, broadcast = false): Promise<{ from: string; json: Record<string, any> }[]> { // eslint-disable-line @typescript-eslint/no-explicit-any
  return new Promise((resolve) => {
    const sock = createSocket('udp4'), out: { from: string; json: Record<string, any> }[] = [] // eslint-disable-line @typescript-eslint/no-explicit-any
    const done = () => { try { sock.close() } catch { /* already closed */ } resolve(out) }
    sock.on('message', (m, r) => { try { out.push({ from: r.address, json: JSON.parse(m.toString()) }) } catch { /* not WiZ */ } if (!broadcast) done() })
    sock.on('error', done)
    sock.bind(0, () => {
      if (broadcast) sock.setBroadcast(true)
      sock.send(JSON.stringify(msg), port, host, (e) => { if (e) done() })
    })
    setTimeout(done, wait)
  })
}

export function broadcastAddresses(): string[] {
  const out = new Set(['255.255.255.255'])
  for (const list of Object.values(networkInterfaces())) for (const i of list ?? []) {
    if (i.family !== 'IPv4' || i.internal) continue
    const ip = i.address.split('.').map(Number), mask = i.netmask.split('.').map(Number)
    out.add(ip.map((o, k) => (o | (~mask[k] & 255))).join('.'))
  }
  return [...out]
}
