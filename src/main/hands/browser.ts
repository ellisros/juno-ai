import { spawn } from 'node:child_process'
import { shell } from 'electron'
import { z } from 'zod'
import { writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BROWSERS, browserCommand, buildIcs, ENGINES, mailto, mapsDirections, searchUrl, type Browser } from './browserLaunch'
import { fetchPublic, firstYoutubeId } from './net'
import { registerTool } from './registry'

/** Opens `url` in the chosen browser; falls back to the default browser and says so. */
export async function openInBrowser(url: string, browser: Browser = 'default'): Promise<{ used: string; note?: string }> {
  const c = browserCommand(browser, url)
  if (c) {
    const ok = await new Promise<boolean>((res) => {
      const p = spawn(c.cmd, c.args, { detached: true, stdio: 'ignore' })
      p.once('error', () => res(false)); p.once('spawn', () => { p.unref(); res(true) })
    })
    if (ok) return { used: browser }
  }
  await shell.openExternal(url)
  return { used: 'default browser', note: browser === 'default' ? undefined : `${browser} was not found, so it opened in the default browser.` }
}

const browser = z.enum(BROWSERS).default('default').describe('Which browser to use. "default" uses the system default.')

registerTool({
  name: 'browser_search',
  description: 'Search for something in a web browser the user can see, e.g. "search cats on firefox". Pick the engine that fits (youtube for videos, maps for places, amazon for shopping, google otherwise).',
  schema: z.object({ query: z.string().min(1).max(300), engine: z.enum(Object.keys(ENGINES) as [string, ...string[]]).default('google'), browser }),
  risk: 'safe', defaultPermission: 'allow',
  describe: (a) => `Search ${a.engine} for “${a.query}”${a.browser === 'default' ? '' : ` in ${a.browser}`}`,
  run: async (a) => {
    const r = await openInBrowser(searchUrl(a.query, a.engine), a.browser)
    return { output: { searched: a.query, engine: a.engine, browser: r.used, note: r.note }, summary: `Searched ${a.engine} for “${a.query}” in ${r.used}` }
  }
})

registerTool({
  name: 'open_url_in_browser',
  description: 'Open a specific website (http or https) in a particular browser such as Firefox, Chrome, Edge or Brave.',
  schema: z.object({ url: z.string().url().max(2000), browser }),
  risk: 'safe', defaultPermission: 'allow',
  describe: (a) => `Open ${new URL(a.url).hostname}${a.browser === 'default' ? '' : ` in ${a.browser}`}`,
  run: async (a) => {
    const u = new URL(a.url)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('Only http and https links can be opened.')
    const r = await openInBrowser(u.toString(), a.browser)
    return { output: { opened: u.toString(), browser: r.used, note: r.note }, summary: `Opened ${u.hostname} in ${r.used}` }
  }
})

registerTool({
  name: 'play_youtube',
  description: 'Find a video on YouTube and start playing the top result in a browser. Use browser_search with engine youtube instead when the user wants to browse results.',
  schema: z.object({ query: z.string().min(1).max(200), browser }),
  risk: 'safe', defaultPermission: 'allow',
  describe: (a) => `Play “${a.query}” on YouTube`,
  run: async (a, ctx) => {
    const id = firstYoutubeId((await fetchPublic(`https://www.youtube.com/results?search_query=${encodeURIComponent(a.query)}`, ctx.signal)).body)
    const r = await openInBrowser(id ? `https://www.youtube.com/watch?v=${id}` : searchUrl(a.query, 'youtube'), a.browser)
    return { output: { played: !!id, browser: r.used, note: id ? r.note : 'Could not pick a video, so the search results are open instead.' }, summary: id ? `Playing “${a.query}” on YouTube` : `Opened YouTube results for “${a.query}”` }
  }
})

registerTool({
  name: 'open_directions',
  description: 'Show directions (or a place) on a map in the browser. Give a destination; origin is optional (defaults to the user\'s current location in the map).',
  schema: z.object({ to: z.string().min(2).max(200), from: z.string().max(200).optional(), mode: z.enum(['driving', 'walking', 'transit', 'bicycling']).default('driving'), browser }),
  risk: 'safe', defaultPermission: 'allow',
  describe: (a) => `Directions to ${a.to}`,
  run: async (a) => { const r = await openInBrowser(mapsDirections(a.to, a.from, a.mode), a.browser); return { output: { to: a.to, browser: r.used }, summary: `Opened directions to ${a.to}` } }
})

const emails = z.array(z.string().email().max(200)).max(10)
registerTool({
  name: 'compose_email',
  description: 'Open a ready-to-send email draft in the user\'s mail app. Juno NEVER sends it: the user reviews it and presses send. Write the full draft.',
  schema: z.object({ to: emails.default([]), subject: z.string().max(200), body: z.string().max(4000), cc: emails.optional() }),
  risk: 'sensitive', defaultPermission: 'ask',
  describe: (a) => `Draft an email${a.to.length ? ` to ${a.to.join(', ')}` : ''}: “${a.subject}”`,
  alwaysLabel: () => 'Always allow email drafts',
  run: async (a) => { await shell.openExternal(mailto(a.to, a.subject, a.body, a.cc)); return { output: { drafted: true, note: 'Opened as a draft; not sent.' }, summary: 'Opened an email draft (not sent)' } }
})

registerTool({
  name: 'add_calendar_event',
  description: 'Create a calendar event: opens it in the user\'s calendar app (Outlook, Apple Calendar, etc.) where they confirm it. start is local time like 2026-03-04T15:30 (work it out from the current date).',
  schema: z.object({ title: z.string().min(1).max(150), start: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/), minutes: z.number().int().min(5).max(1440).default(60), location: z.string().max(150).optional(), notes: z.string().max(1000).optional() }),
  risk: 'safe', defaultPermission: 'allow',
  describe: (a) => `Add “${a.title}” to your calendar (${a.start.replace('T', ' ')})`,
  run: async (a) => {
    const start = new Date(a.start)
    if (Number.isNaN(+start)) throw new Error('That start time is not valid.')
    const id = randomUUID(), f = join(tmpdir(), `juno-event-${id.slice(0, 8)}.ics`)
    await writeFile(f, buildIcs({ title: a.title, start, minutes: a.minutes, location: a.location, notes: a.notes }, id))
    const err = await shell.openPath(f)
    if (err) throw new Error(`No calendar app opened the event (${err}).`)
    return { output: { opened: true, note: 'The calendar app asks the user to confirm.' }, summary: `Opened “${a.title}” in your calendar` }
  }
})
