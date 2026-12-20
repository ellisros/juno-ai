import { z } from 'zod'
import { fetchPublic, htmlToText, parseRss } from './net'
import { registerTool } from './registry'

const q = encodeURIComponent
const json = async <T>(url: string, signal: AbortSignal) => JSON.parse((await fetchPublic(url, signal, { accept: 'application/json' })).body) as T

registerTool({
  name: 'get_news',
  description: 'Current news headlines (with source and date). Give a topic for a specific subject, or leave it empty for top stories.',
  schema: z.object({ topic: z.string().max(100).optional() }),
  risk: 'safe', defaultPermission: 'allow',
  describe: (a) => (a.topic ? `Get news about ${a.topic}` : 'Get the top news'),
  run: async (a, ctx) => {
    const base = 'https://news.google.com/rss', tail = 'hl=en-US&gl=US&ceid=US:en'
    const items = parseRss((await fetchPublic(a.topic ? `${base}/search?q=${q(a.topic)}&${tail}` : `${base}?${tail}`, ctx.signal, { accept: 'application/rss+xml,text/xml' })).body, 8)
    if (!items.length) throw new Error('No headlines came back.')
    return { output: items.map(({ title, source, date }) => ({ title, source, date })), summary: `Got ${items.length} headlines${a.topic ? ` on ${a.topic}` : ''}` }
  }
})

registerTool({
  name: 'convert_currency',
  description: 'Convert an amount between currencies at the latest published rate (ECB), e.g. 100 USD to EUR. Use 3-letter codes.',
  schema: z.object({ amount: z.number().positive().max(1e12), from: z.string().length(3), to: z.string().length(3) }),
  risk: 'safe', defaultPermission: 'allow',
  describe: (a) => `Convert ${a.amount} ${a.from.toUpperCase()} to ${a.to.toUpperCase()}`,
  run: async (a, ctx) => {
    const f = a.from.toUpperCase(), t = a.to.toUpperCase()
    const r = await json<{ date: string; rates: Record<string, number> }>(`https://api.frankfurter.dev/v1/latest?base=${f}&symbols=${t}&amount=${a.amount}`, ctx.signal)
    if (r.rates?.[t] === undefined) throw new Error(`No rate for ${f} to ${t}.`)
    return { output: { amount: a.amount, from: f, to: t, result: r.rates[t], rateDate: r.date }, summary: `${a.amount} ${f} = ${r.rates[t]} ${t}` }
  }
})

registerTool({
  name: 'crypto_price',
  description: 'Current price and 24h change of a cryptocurrency. Use the CoinGecko id (bitcoin, ethereum, solana, dogecoin…) and a fiat currency code.',
  schema: z.object({ coin: z.string().min(2).max(40).regex(/^[a-z0-9-]+$/), currency: z.string().length(3).default('usd') }),
  risk: 'safe', defaultPermission: 'allow',
  describe: (a) => `Check the ${a.coin} price`,
  run: async (a, ctx) => {
    const c = a.currency.toLowerCase()
    const r = await json<Record<string, Record<string, number>>>(`https://api.coingecko.com/api/v3/simple/price?ids=${a.coin}&vs_currencies=${c}&include_24hr_change=true`, ctx.signal)
    const d = r[a.coin]
    if (!d) throw new Error(`CoinGecko has no coin called “${a.coin}”.`)
    return { output: { coin: a.coin, price: d[c], currency: c.toUpperCase(), change24hPercent: d[`${c}_24h_change`] !== undefined ? +d[`${c}_24h_change`].toFixed(2) : undefined }, summary: `${a.coin}: ${d[c]} ${c.toUpperCase()}` }
  }
})

registerTool({
  name: 'define_word',
  description: 'Dictionary definition of an English word, with part of speech and an example.',
  schema: z.object({ word: z.string().min(1).max(40).regex(/^[\p{L}'-]+$/u) }),
  risk: 'safe', defaultPermission: 'allow',
  describe: (a) => `Define “${a.word}”`,
  run: async (a, ctx) => {
    const r = await json<{ meanings: { partOfSpeech: string; definitions: { definition: string; example?: string }[] }[] }[]>(`https://api.dictionaryapi.dev/api/v2/entries/en/${q(a.word)}`, ctx.signal).catch(() => { throw new Error(`No dictionary entry for “${a.word}”.`) })
    const m = r[0].meanings.slice(0, 3).map((x) => ({ partOfSpeech: x.partOfSpeech, definition: x.definitions[0]?.definition, example: x.definitions[0]?.example }))
    return { output: { word: a.word, meanings: m }, summary: `Defined “${a.word}”` }
  }
})

registerTool({
  name: 'wikipedia_summary',
  description: 'A short encyclopedia summary of a person, place, thing or concept from Wikipedia.',
  schema: z.object({ topic: z.string().min(2).max(100) }),
  risk: 'safe', defaultPermission: 'allow',
  describe: (a) => `Look up “${a.topic}” on Wikipedia`,
  run: async (a, ctx) => {
    const s = await json<{ query?: { search?: { title: string }[] } }>(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${q(a.topic)}&srlimit=1&format=json`, ctx.signal)
    const title = s.query?.search?.[0]?.title
    if (!title) throw new Error(`Wikipedia has nothing on “${a.topic}”.`)
    const p = await json<{ title: string; extract: string; description?: string }>(`https://en.wikipedia.org/api/rest_v1/page/summary/${q(title.replace(/ /g, '_'))}`, ctx.signal)
    return { output: { title: p.title, description: p.description, summary: htmlToText(p.extract).text }, summary: `Looked up ${p.title}` }
  }
})
