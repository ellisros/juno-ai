import { existsSync } from 'node:fs'
import { join } from 'node:path'

export const BROWSERS = ['default', 'firefox', 'chrome', 'edge', 'brave', 'opera', 'safari'] as const
export type Browser = (typeof BROWSERS)[number]

export const ENGINES: Record<string, (q: string) => string> = {
  google: (q) => `https://www.google.com/search?q=${q}`,
  duckduckgo: (q) => `https://duckduckgo.com/?q=${q}`,
  bing: (q) => `https://www.bing.com/search?q=${q}`,
  youtube: (q) => `https://www.youtube.com/results?search_query=${q}`,
  wikipedia: (q) => `https://en.wikipedia.org/w/index.php?search=${q}`,
  maps: (q) => `https://www.google.com/maps/search/${q}`,
  github: (q) => `https://github.com/search?q=${q}`,
  reddit: (q) => `https://www.reddit.com/search/?q=${q}`,
  amazon: (q) => `https://www.amazon.com/s?k=${q}`,
  images: (q) => `https://www.google.com/search?tbm=isch&q=${q}`
}
export const searchUrl = (query: string, engine = 'google') => (ENGINES[engine] ?? ENGINES.google)(encodeURIComponent(query))

const WIN: Record<string, [string, string][]> = {
  firefox: [['ProgramFiles', 'Mozilla Firefox\\firefox.exe'], ['ProgramFiles(x86)', 'Mozilla Firefox\\firefox.exe'], ['LOCALAPPDATA', 'Mozilla Firefox\\firefox.exe']],
  chrome: [['ProgramFiles', 'Google\\Chrome\\Application\\chrome.exe'], ['ProgramFiles(x86)', 'Google\\Chrome\\Application\\chrome.exe'], ['LOCALAPPDATA', 'Google\\Chrome\\Application\\chrome.exe']],
  edge: [['ProgramFiles(x86)', 'Microsoft\\Edge\\Application\\msedge.exe'], ['ProgramFiles', 'Microsoft\\Edge\\Application\\msedge.exe']],
  brave: [['ProgramFiles', 'BraveSoftware\\Brave-Browser\\Application\\brave.exe'], ['LOCALAPPDATA', 'BraveSoftware\\Brave-Browser\\Application\\brave.exe']],
  opera: [['LOCALAPPDATA', 'Programs\\Opera\\opera.exe'], ['ProgramFiles', 'Opera\\opera.exe']]
}
const MAC: Record<string, string> = { firefox: 'Firefox', chrome: 'Google Chrome', edge: 'Microsoft Edge', brave: 'Brave Browser', opera: 'Opera', safari: 'Safari' }
const LINUX: Record<string, string> = { firefox: 'firefox', chrome: 'google-chrome', edge: 'microsoft-edge', brave: 'brave-browser', opera: 'opera' }

/** The exact program + args to open `url` in `browser`, or null if that browser is not installed (caller falls back to the default browser). No shell is involved, so the URL is never interpreted. */
export function browserCommand(browser: Browser, url: string, platform = process.platform, env: NodeJS.ProcessEnv = process.env, exists = existsSync): { cmd: string; args: string[] } | null {
  if (browser === 'default') return null
  if (platform === 'win32') {
    for (const [v, rel] of WIN[browser] ?? []) { const base = env[v]; if (base && exists(join(base, rel))) return { cmd: join(base, rel), args: browser === 'firefox' ? ['-new-tab', url] : [url] } }
    return null
  }
  if (platform === 'darwin') return MAC[browser] ? { cmd: 'open', args: ['-a', MAC[browser], url] } : null
  return LINUX[browser] ? { cmd: LINUX[browser], args: [url] } : null
}

export const mapsDirections = (to: string, from?: string, mode = 'driving') =>
  `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(to)}${from ? `&origin=${encodeURIComponent(from)}` : ''}&travelmode=${mode}`

/** mailto: draft the user reviews and sends themselves. Capped because mail clients reject very long links. */
export const mailto = (to: string[], subject: string, body: string, cc: string[] = []) =>
  `mailto:${to.map(encodeURIComponent).join(',')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.slice(0, 1500))}${cc.length ? `&cc=${cc.map(encodeURIComponent).join(',')}` : ''}`

const esc = (t: string) => t.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
const stamp = (d: Date) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}00`
/** Floating local-time event, so it lands at the wall-clock time the user said. */
export function buildIcs(e: { title: string; start: Date; minutes: number; location?: string; notes?: string }, uid: string, now = new Date()): string {
  const end = new Date(e.start.getTime() + e.minutes * 60_000)
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Juno//EN', 'BEGIN:VEVENT', `UID:${uid}@juno`, `DTSTAMP:${stamp(now)}`, `DTSTART:${stamp(e.start)}`, `DTEND:${stamp(end)}`,
    `SUMMARY:${esc(e.title)}`, ...(e.location ? [`LOCATION:${esc(e.location)}`] : []), ...(e.notes ? [`DESCRIPTION:${esc(e.notes)}`] : []), 'END:VEVENT', 'END:VCALENDAR'].join('\r\n') + '\r\n'
}
