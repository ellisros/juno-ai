import { createServer } from 'node:http'
import { shell } from 'electron'
import { z } from 'zod'
import { launchApp, listApps } from '../hands/apps'
import { matchApp } from '../hands/appMatch'
import { registerTool } from '../hands/registry'
import { vault } from '../secrets'
import { settings } from '../settings'
import { authorizeUrl, controlRequest, pkce, SPOTIFY_REDIRECT, SpotifyClient, SpotifyError, type Control } from './spotifyCore'

const RK = 'spotify.refresh'
export const spotify = new SpotifyClient({
  clientId: () => settings.get().integrations.spotify.clientId.trim(),
  getRefresh: () => vault.get(RK),
  setRefresh: (t) => (t ? vault.set(RK, t) : vault.clear(RK))
})
export const spotifyConnected = () => spotify.connected()

/** Browser sign-in (PKCE) with a one-shot listener on the loopback address Spotify requires. */
export async function connectSpotify(): Promise<void> {
  const clientId = settings.get().integrations.spotify.clientId.trim()
  if (!clientId) throw new Error('Paste your Spotify Client ID first.')
  const { verifier, challenge, state } = pkce()
  const code = await new Promise<string>((resolve, reject) => {
    const srv = createServer((req, res) => {
      const u = new URL(req.url ?? '/', SPOTIFY_REDIRECT)
      if (u.pathname !== '/callback') { res.writeHead(404).end(); return }
      const ok = u.searchParams.get('state') === state && u.searchParams.get('code')
      res.writeHead(ok ? 200 : 400, { 'content-type': 'text/html; charset=utf-8' })
        .end(`<body style="font:16px system-ui;background:#0b1020;color:#cfe;display:grid;place-items:center;height:100vh"><p>${ok ? 'Juno is connected to Spotify. You can close this tab.' : 'That did not work. Close this tab and try again from Juno.'}</p>`)
      clearTimeout(timer); srv.close()
      ok ? resolve(u.searchParams.get('code')!) : reject(new Error(u.searchParams.get('error') ?? 'Spotify sign-in was cancelled.'))
    })
    const timer = setTimeout(() => { srv.close(); reject(new Error('Spotify sign-in timed out.')) }, 180_000)
    srv.once('error', (e) => { clearTimeout(timer); reject(new Error((e as NodeJS.ErrnoException).code === 'EADDRINUSE' ? 'Port 43817 is busy. Close whatever is using it and try again.' : e.message)) })
    srv.listen(43817, '127.0.0.1', () => void shell.openExternal(authorizeUrl(clientId, challenge, state)))
  })
  await spotify.exchange(code, verifier)
}

const wakeSpotify = async () => {
  const apps = await listApps(), m = matchApp('Spotify', apps)
  if (m.kind === 'one') await launchApp(m.app)
}
const play = <T,>(fn: (d?: string) => Promise<T>) => spotify.withDevice(fn, wakeSpotify)
const dev = (d?: string) => (d ? `?device_id=${d}` : '')
const on = () => spotify.connected()
const nowLine = async () => {
  const p = await spotify.call<{ is_playing: boolean; item?: { name: string; artists?: { name: string }[]; show?: { name: string } } }>('GET', '/me/player')
  return p?.item ? { playing: p.is_playing, track: p.item.name, by: p.item.artists?.map((a) => a.name).join(', ') ?? p.item.show?.name } : { playing: false }
}

registerTool({
  name: 'spotify_play',
  description: 'Play music on Spotify: a song, album, artist or playlist by name (searches Spotify, and for playlists looks in the user\'s own playlists first). Opens Spotify if it is not running. Leave query empty to resume.',
  schema: z.object({ query: z.string().max(200).optional(), kind: z.enum(['track', 'album', 'artist', 'playlist']).default('track') }),
  risk: 'safe', defaultPermission: 'allow', available: on,
  describe: (a) => (a.query ? `Play “${a.query}” on Spotify` : 'Resume Spotify'),
  run: async (a) => {
    if (!a.query) { await play((d) => spotify.call('PUT', `/me/player/play${dev(d)}`)); return { output: await nowLine(), summary: 'Resumed Spotify' } }
    const hit = await spotify.find(a.query, a.kind)
    await play((d) => spotify.call('PUT', `/me/player/play${dev(d)}`, a.kind === 'track' ? { uris: [hit.uri] } : { context_uri: hit.uri }))
    return { output: { playing: hit.name, by: hit.by, kind: a.kind }, summary: `Playing ${hit.name}${hit.by ? ` — ${hit.by}` : ''}` }
  }
})

registerTool({
  name: 'spotify_control',
  description: 'Control Spotify playback: pause, resume, next, previous, volume (0–100), shuffle and repeat, or like the current song.',
  schema: z.object({ action: z.enum(['pause', 'resume', 'next', 'previous', 'volume', 'shuffle_on', 'shuffle_off', 'repeat_off', 'repeat_track', 'repeat_all', 'like_current']), volume: z.number().int().min(0).max(100).optional() }),
  risk: 'safe', defaultPermission: 'allow', available: on,
  describe: (a) => `Spotify: ${a.action.replace(/_/g, ' ')}${a.volume !== undefined ? ` ${a.volume}%` : ''}`,
  run: async (a) => {
    if (a.action === 'volume' && a.volume === undefined) throw new Error('volume needs a number from 0 to 100.')
    if (a.action === 'like_current') {
      const p = await spotify.call<{ item?: { id: string; name: string } }>('GET', '/me/player')
      if (!p?.item) throw new SpotifyError('Nothing is playing right now.')
      await spotify.call('PUT', '/me/tracks', { ids: [p.item.id] })
      return { output: { liked: p.item.name }, summary: `Liked ${p.item.name}` }
    }
    const r = controlRequest(a.action as Control, a.volume)
    await play((d) => spotify.call(r.method, d ? `${r.path}${r.path.includes('?') ? '&' : '?'}device_id=${d}` : r.path))
    return { output: { done: a.action }, summary: `Spotify: ${a.action.replace(/_/g, ' ')}` }
  }
})

registerTool({
  name: 'spotify_now_playing',
  description: 'What is playing on Spotify right now.',
  schema: z.object({}), risk: 'safe', defaultPermission: 'allow', available: on,
  describe: () => 'Check what is playing on Spotify',
  run: async () => { const n = await nowLine(); return { output: n, summary: 'playing' in n && n.track ? `Now playing ${n.track}` : 'Nothing is playing' } }
})

registerTool({
  name: 'spotify_queue',
  description: 'Add a song to the end of the Spotify queue.',
  schema: z.object({ query: z.string().min(1).max(200) }),
  risk: 'safe', defaultPermission: 'allow', available: on,
  describe: (a) => `Queue “${a.query}” on Spotify`,
  run: async (a) => {
    const hit = await spotify.find(a.query, 'track')
    await play((d) => spotify.call('POST', `/me/player/queue?uri=${encodeURIComponent(hit.uri)}${d ? `&device_id=${d}` : ''}`))
    return { output: { queued: hit.name, by: hit.by }, summary: `Queued ${hit.name}` }
  }
})

// Without a connected account Juno can still drive the desktop app: open a search there, then play/pause/skip with media keys (system_control).
registerTool({
  name: 'spotify_open_search',
  description: 'Spotify is not connected, so this opens the Spotify app on a search for the song/artist/playlist. Tell the user to click play, or offer to connect Spotify in Settings → Connections for full control. Use system_control for play/pause/next.',
  schema: z.object({ query: z.string().min(1).max(200) }),
  risk: 'safe', defaultPermission: 'allow', available: () => !spotify.connected(),
  describe: (a) => `Search Spotify for “${a.query}”`,
  run: async (a) => {
    await shell.openExternal(`spotify:search:${encodeURIComponent(a.query)}`)
    return { output: { opened: 'Spotify search', query: a.query, note: 'The user has to press play; connecting Spotify lets Juno play it directly.' }, summary: `Opened Spotify on “${a.query}”` }
  }
})
