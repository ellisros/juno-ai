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
 * Open a public URL, blocking private/loopback hosts on every redirect hop. Caller reads the body.
 * shortcut: DNS is checked before connecting, not pinned to the connection, so a hostile DNS server could still rebind; pin the address if this ever fetches for untrusted users.
 */
async function openPublic(input: string, signal: AbortSignal, accept: string, timeoutMs: number): Promise<{ res: Response; url: URL }> {
  let url = new URL(input)
  for (let hop = 0; hop < 5; hop++) {
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Only http and https addresses can be used.')
    const host = url.hostname.replace(/^\[|\]$/g, '')
    const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true })
    if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) throw new Error('That address is on a private network, so Juno will not fetch it.')
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]), headers: { 'user-agent': 'Mozilla/5.0 (compatible; Juno)', accept } })
    const loc = res.headers.get('location')
    if (res.status >= 300 && res.status < 400 && loc) { url = new URL(loc, url); continue }
    if (!res.ok) throw new Error(`The site answered ${res.status}.`)
    return { res, url }
  }
  throw new Error('Too many redirects.')
}

async function readCapped(res: Response, max: number): Promise<{ bytes: Buffer; truncated: boolean }> {
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const c of res.body as unknown as AsyncIterable<Uint8Array>) { chunks.push(c); size += c.length; if (size > max) break }
  return { bytes: Buffer.concat(chunks).subarray(0, max), truncated: size > max }
}

/** GET a public web page or API response as text. */
export async function fetchPublic(input: string, signal: AbortSignal, opts: { accept?: string; maxBytes?: number } = {}): Promise<{ url: string; type: string; body: string }> {
  const { res, url } = await openPublic(input, signal, opts.accept ?? 'text/html,text/plain,application/json;q=0.9', 12_000)
  const type = res.headers.get('content-type') ?? ''
  if (!/text\/|json|xml/.test(type)) throw new Error(`That is not a readable page (${type || 'unknown type'}).`)
  return { url: url.toString(), type, body: (await readCapped(res, opts.maxBytes ?? 1_500_000)).bytes.toString('utf8') }
}

/** Download a public file to `dest` (created exclusively, so nothing is ever overwritten). Stops and removes it if it passes `maxBytes`. */
export async function downloadPublic(input: string, dest: string, signal: AbortSignal, maxBytes = 200_000_000): Promise<{ bytes: number; type: string }> {
  const { res } = await openPublic(input, signal, '*/*', 120_000)
  const declared = Number(res.headers.get('content-length') ?? 0)
  if (declared > maxBytes) throw new Error(`That file is ${Math.round(declared / 1e6)} MB, over Juno's ${Math.round(maxBytes / 1e6)} MB download limit.`)
  const { open, unlink } = await import('node:fs/promises')
  const fh = await open(dest, 'wx')
  let size = 0
  try {
    for await (const c of res.body as unknown as AsyncIterable<Uint8Array>) { size += c.length; if (size > maxBytes) throw new Error('The download passed the size limit and was cancelled.'); await fh.write(c) }
  } catch (e) { await fh.close(); await unlink(dest).catch(() => {}); throw e }
  await fh.close()
  return { bytes: size, type: res.headers.get('content-type') ?? '' }
}

export interface RssItem { title: string; source?: string; date?: string; link?: string }
export function parseRss(xml: string, limit = 10): RssItem[] {
  const tag = (b: string, t: string) => { const m = new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`).exec(b); return m ? decode(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')).trim() : undefined }
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, limit).map((m) => ({ title: tag(m[1], 'title') ?? '', source: tag(m[1], 'source'), date: tag(m[1], 'pubDate'), link: tag(m[1], 'link') })).filter((i) => i.title)
}

/** A Google-style YouTube results page lists video ids as "videoId":"xxxxxxxxxxx"; the first is the top hit. */
export const firstYoutubeId = (html: string): string | null => /"videoId":"([\w-]{11})"/.exec(html)?.[1] ?? null

export const WEATHER_CODE: Record<number, string> = {
  0: 'clear', 1: 'mostly clear', 2: 'partly cloudy', 3: 'overcast', 45: 'foggy', 48: 'foggy', 51: 'light drizzle', 53: 'drizzle', 55: 'heavy drizzle',
  61: 'light rain', 63: 'rain', 65: 'heavy rain', 66: 'freezing rain', 67: 'freezing rain', 71: 'light snow', 73: 'snow', 75: 'heavy snow', 77: 'snow grains',
  80: 'light showers', 81: 'showers', 82: 'heavy showers', 85: 'snow showers', 86: 'snow showers', 95: 'thunderstorm', 96: 'thunderstorm with hail', 99: 'thunderstorm with hail'
}
