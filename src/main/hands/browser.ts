import { spawn } from 'node:child_process'
import { shell } from 'electron'
import { z } from 'zod'
import { BROWSERS, browserCommand, ENGINES, searchUrl, type Browser } from './browserLaunch'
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
