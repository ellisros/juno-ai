import { z } from 'zod'
import type { LightInfo } from '@shared/types'
import { registerTool } from '../hands/registry'
import { JsonStore } from '../store'
import { settings } from '../settings'
import { vault } from '../secrets'
import { broadcastAddresses, matchLights, parseColor, rgbToHsv, udpRequest, wizPilot, type Change } from './lightsCore'

const aliases = new JsonStore<{ names: Record<string, string> }>('lights.json', { names: {} })
const HUE_USER = 'hue.user', HA_TOKEN = 'ha.token'

type Light = LightInfo & { ip?: string; raw?: string }
let cache: { at: number; lights: Light[] } = { at: 0, lights: [] }
const fetchJson = async (url: string, init?: RequestInit) => {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(6000) })
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`)
  return (await r.json()) as any // eslint-disable-line @typescript-eslint/no-explicit-any
}

// ── WiZ (local network, no account) ────────────────────────────
async function wizScan(): Promise<Light[]> {
  const seen = new Map<string, Light>()
  for (const r of (await Promise.all(broadcastAddresses().map((b) => udpRequest(b, 38899, { method: 'getPilot', params: {} }, 1500, true)))).flat()) {
    const p = r.json.result
    if (!p || seen.has(r.from)) continue
    seen.set(r.from, { id: `wiz:${r.from}`, name: `WiZ light ${String(p.mac ?? r.from).slice(-4)}`, backend: 'wiz', on: !!p.state, brightness: p.dimming, ip: r.from })
  }
  return [...seen.values()]
}
async function wizSet(l: Light, c: Change): Promise<void> {
  const send = (p: object) => udpRequest(l.ip!, 38899, { method: 'setPilot', params: p }, 1500)
  if (c.flash) { for (let i = 0; i < 3; i++) { await send({ state: false }); await new Promise((r) => setTimeout(r, 350)); await send({ state: true }); await new Promise((r) => setTimeout(r, 350)) }; return }
  const params = wizPilot(c)
  if (params.state === undefined && Object.keys(params).length) params.state = true // setting brightness or colour turns it on
  const [r] = await send(params)
  if (!r || r.json.error) throw new Error(`The ${l.name} did not respond.`)
}

// ── Philips Hue (bridge on the LAN, API v1) ────────────────────
const hueIp = () => settings.get().integrations.hue.bridgeIp.trim()
export async function hueFind(): Promise<string[]> {
  const list = (await fetchJson('https://discovery.meethue.com')) as { internalipaddress: string }[]
  return list.map((b) => b.internalipaddress)
}
export async function huePair(ip: string): Promise<void> {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) throw new Error('That is not an IP address.')
  const r = await fetchJson(`http://${ip}/api`, { method: 'POST', body: JSON.stringify({ devicetype: 'juno#desktop' }) })
  const ok = r?.[0]?.success?.username
  if (!ok) throw new Error(r?.[0]?.error?.type === 101 ? 'Press the round button on top of your Hue bridge, then try again within 30 seconds.' : (r?.[0]?.error?.description ?? 'The bridge refused.'))
  vault.set(HUE_USER, ok)
  settings.update({ integrations: { hue: { bridgeIp: ip } } })
}
export const hueForget = () => { vault.clear(HUE_USER); settings.update({ integrations: { hue: { bridgeIp: '' } } }) }
export const huePaired = () => !!hueIp() && !!vault.get(HUE_USER)
async function hueList(): Promise<Light[]> {
  const j = await fetchJson(`http://${hueIp()}/api/${vault.get(HUE_USER)}/lights`)
  return Object.entries(j as Record<string, any>).map(([n, l]) => ({ id: `hue:${n}`, name: l.name, backend: 'hue' as const, on: l.state?.on && l.state?.reachable !== false, brightness: l.state?.bri ? Math.round(l.state.bri / 2.54) : undefined })) // eslint-disable-line @typescript-eslint/no-explicit-any
}
async function hueSet(l: Light, c: Change): Promise<void> {
  const s: Record<string, unknown> = {}
  if (c.flash) s.alert = 'select'
  if (c.on !== undefined) s.on = c.on
  if (c.brightness !== undefined) { s.bri = Math.max(1, Math.round(c.brightness * 2.54)); if (c.on === undefined) s.on = true }
  if (c.rgb) { const h = rgbToHsv(c.rgb); Object.assign(s, { hue: Math.round(h.h / 360 * 65535), sat: Math.round(h.s * 254), on: true }); if (c.brightness === undefined) s.bri = Math.max(1, Math.round(h.v * 254)) }
  if (c.kelvin) Object.assign(s, { ct: Math.max(153, Math.min(500, Math.round(1e6 / c.kelvin))), on: true })
  const r = await fetchJson(`http://${hueIp()}/api/${vault.get(HUE_USER)}/lights/${l.id.slice(4)}/state`, { method: 'PUT', body: JSON.stringify(s) })
  if (r?.[0]?.error) throw new Error(r[0].error.description)
}

// ── Home Assistant (anything HA can see: Hue, Tuya, IKEA, Shelly…) ──
const haUrl = () => settings.get().integrations.homeAssistant.url.trim().replace(/\/+$/, '')
export const haConfigured = () => !!haUrl() && !!vault.get(HA_TOKEN)
const ha = (path: string, init?: RequestInit) => fetchJson(`${haUrl()}/api${path}`, { ...init, headers: { authorization: `Bearer ${vault.get(HA_TOKEN)}`, 'content-type': 'application/json' } })
export async function haSave(url: string, token: string): Promise<void> {
  const u = new URL(url)
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('Use the full address, like http://homeassistant.local:8123')
  const base = u.origin
  const r = await fetchJson(`${base}/api/`, { headers: { authorization: `Bearer ${token}` } }).catch((e: Error) => { throw new Error(`Could not sign in to Home Assistant (${e.message}). Check the address and the long-lived token.`) })
  if (!r?.message) throw new Error('That does not look like Home Assistant.')
  vault.set(HA_TOKEN, token.trim())
  settings.update({ integrations: { homeAssistant: { url: base } } })
}
export const haForget = () => { vault.clear(HA_TOKEN); settings.update({ integrations: { homeAssistant: { url: '' } } }) }
async function haLights(): Promise<Light[]> {
  const st = (await ha('/states')) as { entity_id: string; state: string; attributes: { friendly_name?: string; brightness?: number } }[]
  return st.filter((e) => e.entity_id.startsWith('light.')).map((e) => ({ id: `ha:${e.entity_id}`, name: e.attributes.friendly_name ?? e.entity_id, backend: 'ha' as const, on: e.state === 'on', brightness: e.attributes.brightness ? Math.round(e.attributes.brightness / 2.55) : undefined }))
}
async function haSet(l: Light, c: Change): Promise<void> {
  const entity_id = l.id.slice(3)
  if (c.on === false) return void (await ha('/services/light/turn_off', { method: 'POST', body: JSON.stringify({ entity_id }) }))
  const d: Record<string, unknown> = { entity_id }
  if (c.brightness !== undefined) d.brightness_pct = Math.round(c.brightness)
  if (c.rgb) d.rgb_color = c.rgb
  if (c.kelvin) d.color_temp_kelvin = c.kelvin
  if (c.flash) d.flash = 'short'
  await ha('/services/light/turn_on', { method: 'POST', body: JSON.stringify(d) })
}

// ── shared ─────────────────────────────────────────────────────
const named = (l: Light): Light => ({ ...l, name: aliases.get().names[l.id] ?? l.name })
export async function scanLights(force = true): Promise<LightInfo[]> {
  if (!force && Date.now() - cache.at < 60_000) return cache.lights
  const jobs: Promise<Light[]>[] = [wizScan()]
  if (huePaired()) jobs.push(hueList())
  if (haConfigured()) jobs.push(haLights())
  const errors: string[] = []
  const all = (await Promise.all(jobs.map((j) => j.catch((e: Error) => { errors.push(e.message); return [] as Light[] })))).flat().map(named)
  cache = { at: Date.now(), lights: all }
  if (!all.length && errors.length) throw new Error(errors.join('; '))
  return all
}
const setters = { wiz: wizSet, hue: hueSet, ha: haSet }

registerTool({
  name: 'lights_list',
  description: 'Find the smart lights Juno can control and show their names and state. Scans the home network for WiZ bulbs and includes lights from a connected Philips Hue bridge or Home Assistant. Call this before lights_set if you do not know the names.',
  schema: z.object({}),
  risk: 'safe', defaultPermission: 'allow',
  describe: () => 'Look for smart lights',
  run: async () => {
    const l = await scanLights(true)
    return { output: { lights: l.map(({ id, name, backend, on, brightness }) => ({ id, name, backend, on, brightness })), hint: l.length ? undefined : 'No lights found. WiZ bulbs must be on the same Wi-Fi with "Allow local communication" on; Hue and Home Assistant are connected in Settings → Connections.' }, summary: `Found ${l.length} light${l.length === 1 ? '' : 's'}` }
  }
})

registerTool({
  name: 'lights_set',
  description: 'Turn smart lights on or off, set brightness (0–100), colour ("red", "#ff8800"), or white warmth ("warm", "cool", "3000K"). target is a light name, part of a name, or "all". flash:true blinks the light so the user can see which one it is.',
  schema: z.object({ target: z.string().min(1).max(80), power: z.enum(['on', 'off']).optional(), brightness: z.number().min(0).max(100).optional(), color: z.string().max(30).optional(), flash: z.boolean().optional() }),
  risk: 'safe', defaultPermission: 'allow',
  describe: (a) => `Lights “${a.target}”: ${[a.power, a.brightness !== undefined && `${a.brightness}%`, a.color, a.flash && 'flash'].filter(Boolean).join(', ') || 'no change'}`,
  run: async (a) => {
    const all = await scanLights(false), hit = matchLights(a.target, all)
    if (!hit.length) throw new Error(`No light matches “${a.target}”. Known lights: ${all.map((l) => l.name).join(', ') || 'none found'}.`)
    const c: Change = { ...(a.color ? parseColor(a.color) : {}), flash: a.flash }
    if (a.power) c.on = a.power === 'on'
    if (a.brightness !== undefined) { if (a.brightness === 0) c.on = false; else c.brightness = a.brightness }
    const results = await Promise.allSettled(hit.map((l) => setters[l.backend](l, c)))
    const failed = results.flatMap((r, i) => (r.status === 'rejected' ? [`${hit[i].name}: ${(r.reason as Error).message}`] : []))
    cache.at = 0
    if (failed.length === hit.length) throw new Error(failed.join('; '))
    return { output: { changed: hit.filter((_, i) => results[i].status === 'fulfilled').map((l) => l.name), failed }, summary: `Updated ${hit.length - failed.length} light${hit.length - failed.length === 1 ? '' : 's'}` }
  }
})

registerTool({
  name: 'lights_rename',
  description: 'Give a light a friendly name the user will say (e.g. "desk lamp"). Use the exact current name or id from lights_list.',
  schema: z.object({ target: z.string().min(1).max(80), name: z.string().min(1).max(40) }),
  risk: 'safe', defaultPermission: 'allow',
  describe: (a) => `Rename “${a.target}” to “${a.name}”`,
  run: async (a) => {
    const hit = matchLights(a.target, await scanLights(false))
    if (hit.length !== 1) throw new Error(hit.length ? `That matches ${hit.length} lights; use the exact name.` : 'No light matches that.')
    aliases.update((d) => { d.names[hit[0].id] = a.name })
    cache.at = 0
    return { output: { renamed: a.name }, summary: `Named it “${a.name}”` }
  }
})

// Other Home Assistant devices. Locks, alarms and scripts are deliberately not reachable.
const HA_DOMAINS = ['switch', 'scene', 'climate', 'cover', 'fan', 'media_player', 'vacuum', 'input_boolean', 'humidifier', 'button', 'select', 'number', 'light'] as const
registerTool({
  name: 'ha_find_entities',
  description: 'Search Home Assistant devices by name (thermostats, switches, plugs, blinds, fans, TVs, scenes…). Returns entity ids and states.',
  schema: z.object({ query: z.string().max(60).default(''), domain: z.enum(HA_DOMAINS).optional() }),
  risk: 'safe', defaultPermission: 'allow', available: () => haConfigured(),
  describe: (a) => `Look up “${a.query || 'devices'}” in Home Assistant`,
  run: async (a) => {
    const q = a.query.toLowerCase(), st = (await ha('/states')) as { entity_id: string; state: string; attributes: { friendly_name?: string } }[]
    const hits = st.filter((e) => (HA_DOMAINS as readonly string[]).includes(e.entity_id.split('.')[0]) && (!a.domain || e.entity_id.startsWith(`${a.domain}.`)) && `${e.entity_id} ${e.attributes.friendly_name ?? ''}`.toLowerCase().includes(q)).slice(0, 30)
    return { output: hits.map((e) => ({ entity_id: e.entity_id, name: e.attributes.friendly_name, state: e.state })), summary: `Found ${hits.length} Home Assistant device${hits.length === 1 ? '' : 's'}` }
  }
})
registerTool({
  name: 'ha_call_service',
  description: 'Operate a Home Assistant device: e.g. domain "climate" service "set_temperature" data {"temperature":21}; "switch"/"turn_on"; "cover"/"close_cover"; "scene"/"turn_on". Find entity ids with ha_find_entities first. The user is asked before it runs.',
  schema: z.object({ domain: z.enum(HA_DOMAINS), service: z.string().regex(/^[a-z_]{2,40}$/), entity_id: z.string().regex(/^[a-z_]+\.[a-z0-9_]+$/), data: z.record(z.string(), z.union([z.string().max(100), z.number(), z.boolean()])).optional() }),
  risk: 'sensitive', defaultPermission: 'ask', available: () => haConfigured(),
  describe: (a) => `Home Assistant: ${a.domain}.${a.service} on ${a.entity_id}`,
  alwaysLabel: () => 'Always allow Home Assistant actions',
  run: async (a) => {
    if (!a.entity_id.startsWith(`${a.domain}.`)) throw new Error('The entity does not belong to that domain.')
    await ha(`/services/${a.domain}/${a.service}`, { method: 'POST', body: JSON.stringify({ ...Object.fromEntries(Object.entries(a.data ?? {}).filter(([k]) => !/^(entity_id|device_id|area_id|floor_id|label_id)$/.test(k))), entity_id: a.entity_id }) })
    return { output: { done: `${a.domain}.${a.service}`, entity_id: a.entity_id }, summary: `Home Assistant: ${a.service.replace(/_/g, ' ')} ${a.entity_id}` }
  }
})
