import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'

/** Loopback, private, link-local, CGNAT and other non-public addresses (v4 and v6). */
export function isPrivateAddress(ip: string): boolean {
  const v = ip.toLowerCase()
  const m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v)
  if (m) return isPrivateAddress(m[1])
  if (isIP(v) === 6) return v === '::' || v === '::1' || /^f[cd]/.test(v) || /^fe[89ab]/.test(v)
  const [a, b] = v.split('.').map(Number)
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…' }
const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) =>
  e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e.toLowerCase()] ?? m)

export function htmlToText(html: string, max = 12_000): { title: string; text: string } {
  const title = decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '').trim()
  const text = decode(html
    .replace(/<(head|title|script|style|noscript|svg|nav|footer|header|form|iframe)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|li|h[1-6]|tr|br|section|article)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' '))
    .replace(/[ \t\f\v]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  return { title, text: text.slice(0, max) }
}

export interface SearchHit { title: string; url: string; snippet: string }

/** Parses DuckDuckGo's HTML results page. Fragile by nature (it is scraping); the caller falls back when it finds nothing. */
export function parseDuckDuckGo(html: string): SearchHit[] {
  const out: SearchHit[] = []
  const strip = (x: string) => decode(x.replace(/<[^>]+>/g, '')).trim()
  for (const block of html.split(/(?=<a[^>]*class="result__a")/).filter((b) => b.includes('result__a'))) {
    if (out.length >= 8) break
    const a = /<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(block)
    if (!a) continue
    let url = decode(a[1])
    const real = /[?&]uddg=([^&]+)/.exec(url)
    if (real) url = decodeURIComponent(real[1])
    else if (url.startsWith('//')) url = `https:${url}`
    if (!/^https?:\/\//.test(url) || /duckduckgo\.com\/y\.js/.test(url)) continue // skip ads
    out.push({ title: strip(a[2]), url, snippet: strip(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/.exec(block)?.[1] ?? '') })
  }
  return out
}

/**
 * GET a public web page as text. Blocks private/loopback hosts on every redirect hop and caps size and time.
 * shortcut: DNS is checked before connecting, not pinned to the connection, so a hostile DNS server could still rebind; pin the address if this ever fetches for untrusted users.
 */
export async function fetchPublic(input: string, signal: AbortSignal, opts: { accept?: string; maxBytes?: number } = {}): Promise<{ url: string; type: string; body: string }> {
  let url = new URL(input)
  for (let hop = 0; hop < 5; hop++) {
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Only http and https pages can be read.')
    const host = url.hostname.replace(/^\[|\]$/g, '')
    const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true })
    if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) throw new Error('That address is on a private network, so Juno will not fetch it.')
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]), headers: { 'user-agent': 'Mozilla/5.0 (compatible; Juno)', accept: opts.accept ?? 'text/html,text/plain,application/json;q=0.9' } })
    const loc = res.headers.get('location')
    if (res.status >= 300 && res.status < 400 && loc) { url = new URL(loc, url); continue }
    if (!res.ok) throw new Error(`The site answered ${res.status}.`)
    const type = res.headers.get('content-type') ?? ''
    if (!/text\/|json|xml/.test(type)) throw new Error(`That is not a readable page (${type || 'unknown type'}).`)
    const max = opts.maxBytes ?? 1_500_000, chunks: Uint8Array[] = []
    let size = 0
    for await (const c of res.body as unknown as AsyncIterable<Uint8Array>) { chunks.push(c); size += c.length; if (size > max) break }
    return { url: url.toString(), type, body: Buffer.concat(chunks).subarray(0, max).toString('utf8') }
  }
  throw new Error('Too many redirects.')
}

export const WEATHER_CODE: Record<number, string> = {
  0: 'clear', 1: 'mostly clear', 2: 'partly cloudy', 3: 'overcast', 45: 'foggy', 48: 'foggy', 51: 'light drizzle', 53: 'drizzle', 55: 'heavy drizzle',
  61: 'light rain', 63: 'rain', 65: 'heavy rain', 66: 'freezing rain', 67: 'freezing rain', 71: 'light snow', 73: 'snow', 75: 'heavy snow', 77: 'snow grains',
  80: 'light showers', 81: 'showers', 82: 'heavy showers', 85: 'snow showers', 86: 'snow showers', 95: 'thunderstorm', 96: 'thunderstorm with hail', 99: 'thunderstorm with hail'
}
