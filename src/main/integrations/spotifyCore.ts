import { createHash, randomBytes } from 'node:crypto'

export const SPOTIFY_REDIRECT = 'http://127.0.0.1:43817/callback'
const SCOPES = 'user-read-playback-state user-modify-playback-state user-read-currently-playing playlist-read-private user-library-modify'
const b64url = (b: Buffer) => b.toString('base64url')

/** PKCE: no client secret is ever needed or stored. */
export function pkce(): { verifier: string; challenge: string; state: string } {
  const verifier = b64url(randomBytes(64))
  return { verifier, challenge: b64url(createHash('sha256').update(verifier).digest()), state: b64url(randomBytes(16)) }
}
export function authorizeUrl(clientId: string, challenge: string, state: string, base = 'https://accounts.spotify.com'): string {
  const p = new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: SPOTIFY_REDIRECT, scope: SCOPES, code_challenge_method: 'S256', code_challenge: challenge, state })
  return `${base}/authorize?${p}`
}

export type Kind = 'track' | 'album' | 'artist' | 'playlist'
export interface Device { id: string | null; name: string; type: string; is_active: boolean; is_restricted?: boolean }

/** Prefer the active device, then a computer, then anything usable. */
export function pickDevice(devices: Device[]): Device | undefined {
  const ok = devices.filter((d) => d.id && !d.is_restricted)
  return ok.find((d) => d.is_active) ?? ok.find((d) => /computer/i.test(d.type)) ?? ok[0]
}

export type Control = 'pause' | 'resume' | 'next' | 'previous' | 'volume' | 'shuffle_on' | 'shuffle_off' | 'repeat_off' | 'repeat_track' | 'repeat_all'
export function controlRequest(action: Control, volume?: number): { method: 'PUT' | 'POST'; path: string } {
  switch (action) {
    case 'pause': return { method: 'PUT', path: '/me/player/pause' }
    case 'resume': return { method: 'PUT', path: '/me/player/play' }
    case 'next': return { method: 'POST', path: '/me/player/next' }
    case 'previous': return { method: 'POST', path: '/me/player/previous' }
    case 'volume': return { method: 'PUT', path: `/me/player/volume?volume_percent=${Math.max(0, Math.min(100, Math.round(volume ?? 50)))}` }
    case 'shuffle_on': return { method: 'PUT', path: '/me/player/shuffle?state=true' }
    case 'shuffle_off': return { method: 'PUT', path: '/me/player/shuffle?state=false' }
    case 'repeat_off': return { method: 'PUT', path: '/me/player/repeat?state=off' }
    case 'repeat_track': return { method: 'PUT', path: '/me/player/repeat?state=track' }
    case 'repeat_all': return { method: 'PUT', path: '/me/player/repeat?state=context' }
  }
}

export class SpotifyError extends Error {
  status: number; reason: string
  constructor(message: string, status = 0, reason = '') { super(message); this.status = status; this.reason = reason }
}

export interface ClientOpts {
  clientId: () => string
  getRefresh: () => string | null
  setRefresh: (t: string | null) => void
  apiBase?: string
  accountsBase?: string
}

export class SpotifyClient {
  private access = ''
  private expires = 0
  private o: ClientOpts
  constructor(o: ClientOpts) { this.o = o }
  private get api() { return this.o.apiBase ?? 'https://api.spotify.com/v1' }
  private get accounts() { return this.o.accountsBase ?? 'https://accounts.spotify.com' }

  connected(): boolean { return !!this.o.getRefresh() }

  private async token(body: URLSearchParams): Promise<void> {
    const r = await fetch(`${this.accounts}/api/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body })
    const j = (await r.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; error_description?: string; error?: string }
    if (!r.ok || !j.access_token) {
      if (j.error === 'invalid_grant') this.o.setRefresh(null) // revoked or expired: ask the user to connect again
      throw new SpotifyError(j.error === 'invalid_grant' ? 'Spotify access expired. Reconnect Spotify in Settings → Connections.' : `Spotify sign-in failed: ${j.error_description ?? j.error ?? r.status}`, r.status)
    }
    this.access = j.access_token; this.expires = Date.now() + (j.expires_in ?? 3600) * 1000 - 60_000
    if (j.refresh_token) this.o.setRefresh(j.refresh_token)
  }
  async exchange(code: string, verifier: string): Promise<void> {
    await this.token(new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: SPOTIFY_REDIRECT, client_id: this.o.clientId(), code_verifier: verifier }))
  }
  disconnect(): void { this.access = ''; this.o.setRefresh(null) }

  async call<T = unknown>(method: string, path: string, body?: unknown, retry = true): Promise<T | null> {
    const refresh = this.o.getRefresh()
    if (!refresh) throw new SpotifyError('Spotify is not connected. Connect it in Settings → Connections.')
    if (!this.access || Date.now() > this.expires) await this.token(new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refresh, client_id: this.o.clientId() }))
    const r = await fetch(`${this.api}${path}`, { method, headers: { authorization: `Bearer ${this.access}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
    if (r.status === 401 && retry) { this.expires = 0; return this.call(method, path, body, false) }
    if (r.status === 429) throw new SpotifyError(`Spotify is rate limiting requests; try again in ${r.headers.get('retry-after') ?? 'a few'} seconds.`, 429)
    if (r.status === 204 || (r.ok && !(r.headers.get('content-type') ?? '').includes('json'))) return null
    const j = (await r.json().catch(() => ({}))) as { error?: { message?: string; reason?: string } } & T
    if (!r.ok) {
      const reason = j.error?.reason ?? ''
      throw new SpotifyError(r.status === 403 && reason === 'PREMIUM_REQUIRED' ? 'Spotify only lets apps control playback on Premium accounts.' : r.status === 404 && reason === 'NO_ACTIVE_DEVICE' ? 'No Spotify player is open.' : `Spotify said: ${j.error?.message ?? r.status}`, r.status, reason)
    }
    return j as T
  }

  devices = async (): Promise<Device[]> => ((await this.call<{ devices: Device[] }>('GET', '/me/player/devices'))?.devices ?? [])

  /** The first search hit for something to play, as { uri, name, by }. */
  async find(query: string, kind: Kind): Promise<{ uri: string; name: string; by?: string }> {
    if (kind === 'playlist') { // the user's own playlists first ("my chill playlist")
      const mine = await this.call<{ items: { uri: string; name: string }[] }>('GET', '/me/playlists?limit=50')
      const q = query.toLowerCase(), hit = mine?.items?.find((p) => p && p.name.toLowerCase().includes(q))
      if (hit) return { uri: hit.uri, name: hit.name, by: 'your playlists' }
    }
    const r = await this.call<Record<string, { items: { uri: string; name: string; artists?: { name: string }[]; owner?: { display_name?: string } }[] }>>('GET', `/search?q=${encodeURIComponent(query)}&type=${kind}&limit=5`)
    const it = r?.[`${kind}s`]?.items?.find(Boolean)
    if (!it) throw new SpotifyError(`Spotify found no ${kind} for “${query}”.`)
    return { uri: it.uri, name: it.name, by: it.artists?.map((a) => a.name).join(', ') ?? it.owner?.display_name }
  }

  /** Run a playback command, waking a device first if none is active. `launch` should start the Spotify app. */
  async withDevice<T>(fn: (deviceId?: string) => Promise<T>, launch: () => Promise<void>): Promise<T> {
    let list = await this.devices()
    if (!list.some((d) => d.is_active)) {
      if (!pickDevice(list)) { await launch().catch(() => {}); for (let i = 0; i < 12 && !pickDevice(list); i++) { await new Promise((r) => setTimeout(r, 1000)); list = await this.devices() } }
      const d = pickDevice(list)
      if (!d) throw new SpotifyError('No Spotify player is open. Open Spotify on a phone or computer, then try again.')
      return fn(d.id!)
    }
    return fn()
  }
}
