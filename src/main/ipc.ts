import { app, BrowserWindow, dialog, ipcMain, systemPreferences, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import type { ChatEvent, ChatEventBody, IntegrationStatus, WindowMode } from '@shared/types'
import { runTurn } from './brain/agent'
import { answerConfirmation } from './brain/confirmations'
import { getProvider } from './brain/providers'
import { conversations } from './conversations'
import { hands } from './hands/registry'
import { memory } from './memory/memory'
import { APP_ORIGIN } from './assets'
import { aiStatus, clearApiKey, saveApiKey } from './secrets'
import { settings } from './settings'
import { haConfigured, haForget, haSave, hueFind, hueForget, huePair, huePaired, scanLights } from './integrations/home'
import { connectSpotify, spotify, spotifyConnected } from './integrations/spotify'
import { SPOTIFY_REDIRECT } from './integrations/spotifyCore'
import { mcp } from './mcp/manager'
import { updates } from './updates'
import { allWindows, getFloating, setMainMode, summon } from './windows'

const trusted = (e: IpcMainInvokeEvent) => {
  const url = e.senderFrame?.url ?? ''
  const dev = process.env['ELECTRON_RENDERER_URL']
  return url.startsWith(`${APP_ORIGIN}/`) || (!!dev && url.startsWith(dev))
}
function handle<A extends unknown[], R>(ch: string, fn: (e: IpcMainInvokeEvent, ...a: A) => R | Promise<R>): void {
  ipcMain.handle(ch, (e, ...a) => { if (!trusted(e)) throw new Error('Untrusted sender'); return fn(e, ...(a as A)) })
}
const broadcast = (ch: string, ...a: unknown[]) => allWindows().forEach((w) => w.webContents.send(ch, ...a))
const modeOf = (e: IpcMainInvokeEvent): WindowMode => {
  const w = BrowserWindow.fromWebContents(e.sender)
  return w && w === getFloating() ? 'floating' : w && w.getSize()[0] < 500 ? 'compact' : 'full'
}

const intStatus = (): IntegrationStatus => {
  const i = settings.get().integrations
  return {
    spotify: { clientId: !!i.spotify.clientId.trim(), connected: spotifyConnected(), redirectUri: SPOTIFY_REDIRECT },
    hue: { bridgeIp: i.hue.bridgeIp, paired: huePaired() },
    homeAssistant: { url: i.homeAssistant.url, hasToken: haConfigured() }
  }
}
const MCP_SERVER = z.object({ name: z.string().regex(/^[a-z0-9-]{1,20}$/, 'Use 1–20 lowercase letters, digits or dashes'), command: z.string().trim().min(1).max(300), args: z.array(z.string().max(500)).max(40), enabled: z.boolean() })
const running = new Map<string, AbortController>()
const id = z.string().min(1).max(100)
const CATS = z.enum(['profile', 'preference', 'project', 'app', 'instruction', 'other'])

export function setupIpc(): void {
  settings.onChange((s) => broadcast('settings:changed', s))
  mcp.onChange(() => broadcast('mcp:changed'))
  updates.onChange(() => broadcast('updates:changed'))
  conversations.onListChange(() => broadcast('chat:list-changed'))
  memory.onChange(() => broadcast('memory:changed'))

  handle('app:info', async (e) => ({
    version: app.getVersion(), platform: process.platform, originId: e.sender.id, mode: modeOf(e),
    micAccess: process.platform === 'linux' ? 'granted' : systemPreferences.getMediaAccessStatus('microphone')
  }))
  handle('app:request-mic', async () => {
    if (process.platform === 'darwin') return (await systemPreferences.askForMediaAccess('microphone')) ? 'granted' : 'denied'
    return process.platform === 'linux' ? 'granted' : systemPreferences.getMediaAccessStatus('microphone')
  })

  handle('settings:get', () => settings.get())
  handle('settings:update', (_e, patch: unknown) => {
    const p = z.record(z.string(), z.unknown()).parse(patch)
    // Plug-in servers launch programs, so their config is checked strictly here.
    if (p.mcp !== undefined) p.mcp = z.object({ servers: z.array(MCP_SERVER).max(30).refine((l) => new Set(l.map((x) => x.name)).size === l.length, 'Server names must be unique') }).parse(p.mcp)
    const s = settings.update(p as never)
    app.setLoginItemSettings({ openAtLogin: s.app.launchAtLogin })
    getFloating()?.setOpacity(s.app.floatOpacity)
    return s
  })

  handle('ai:status', () => aiStatus())
  handle('ai:save-key', (_e, key: unknown) => { saveApiKey(z.string().min(8).max(500).parse(key)); return aiStatus() })
  handle('ai:clear-key', () => { clearApiKey(); return aiStatus() })
  handle('ai:test', () => getProvider().test())

  handle('chat:list', () => conversations.list())
  handle('chat:get', (_e, cid: unknown) => conversations.get(id.parse(cid)))
  handle('chat:create', () => conversations.create())
  handle('chat:remove', (_e, cid: unknown) => { running.get(id.parse(cid))?.abort(); conversations.remove(cid as string) })
  handle('chat:rename', (_e, cid: unknown, title: unknown) => conversations.rename(id.parse(cid), z.string().max(200).parse(title)))
  handle('chat:send', async (e, cid: unknown, text: unknown, via: unknown) => {
    const conversationId = id.parse(cid)
    const body = z.string().trim().min(1).max(8000).parse(text)
    if (running.has(conversationId)) throw new Error('Juno is still replying to the last message.')
    const ctl = new AbortController()
    running.set(conversationId, ctl)
    const originId = e.sender.id
    const emit = (ev: ChatEventBody) => broadcast('chat:event', { ...ev, conversationId, originId } satisfies ChatEvent)
    // Not awaited: progress streams back through chat:event.
    void runTurn({ conversationId, text: body, via: via === 'voice' ? 'voice' : 'text', emit, signal: ctl.signal })
      .catch((err) => emit({ type: 'error', code: 'unknown', message: (err as Error).message }))
      .finally(() => running.delete(conversationId))
  })
  handle('chat:cancel', (_e, cid: unknown) => { running.get(id.parse(cid))?.abort() })

  handle('memory:list', () => memory.list())
  handle('memory:add', (_e, t: unknown, c: unknown) => memory.add(z.string().max(500).parse(t), CATS.parse(c), 'user'))
  handle('memory:update', (_e, mid: unknown, t: unknown, c: unknown) => memory.update(id.parse(mid), z.string().max(500).parse(t), CATS.parse(c)))
  handle('memory:remove', (_e, mid: unknown) => { memory.remove(id.parse(mid)) })
  handle('memory:clear', () => memory.clear())

  handle('hands:tools', () => hands.info())
  handle('hands:set-permission', (_e, tool: unknown, p: unknown) => {
    const name = id.parse(tool)
    const perm = z.enum(['allow', 'ask', 'deny']).parse(p)
    const info = hands.info().find((t) => t.name === name)
    if (!info) throw new Error('Unknown tool')
    if (info.locked && perm === 'allow') throw new Error('Destructive actions always ask first.')
    settings.update({ hands: { permissions: { ...settings.get().hands.permissions, [name]: perm } } })
  })
  handle('hands:history', () => hands.history())
  handle('hands:clear-history', () => hands.clearHistory())
  handle('hands:confirm', (_e, cid: unknown, d: unknown) => answerConfirmation(id.parse(cid), z.enum(['allow', 'always', 'deny']).parse(d)))
  handle('hands:add-folder', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory'], title: 'Let Juno access this folder' })
    const dir = r.filePaths[0]
    if (!dir) return null
    settings.update({ hands: { folders: [...new Set([...settings.get().hands.folders, dir])] } })
    return dir
  })

  handle('int:status', () => intStatus())
  handle('int:spotify-connect', async () => { await connectSpotify(); return intStatus() })
  handle('int:spotify-disconnect', () => { spotify.disconnect(); return intStatus() })
  handle('int:hue-find', () => hueFind())
  handle('int:hue-pair', async (_e, ip: unknown) => { await huePair(z.string().max(45).parse(ip)); return intStatus() })
  handle('int:hue-forget', () => { hueForget(); return intStatus() })
  handle('int:ha-save', async (_e, url: unknown, token: unknown) => { await haSave(z.string().max(300).parse(url), z.string().min(10).max(2000).parse(token)); return intStatus() })
  handle('int:ha-forget', () => { haForget(); return intStatus() })
  handle('int:scan-lights', () => scanLights(true))

  handle('mcp:status', () => mcp.status())
  handle('mcp:restart', (_e, n: unknown) => mcp.restart(z.string().max(20).parse(n)))
  handle('mcp:set-env', (_e, n: unknown, t: unknown) => mcp.setEnv(z.string().regex(/^[a-z0-9-]{1,20}$/).parse(n), z.string().max(8000).parse(t)))

  handle('updates:status', () => updates.status())
  handle('updates:check', () => updates.check())
  handle('updates:install', () => updates.install())

  handle('window:set-mode', (_e, m: unknown) => setMainMode(z.enum(['full', 'compact', 'floating']).parse(m)))
  ipcMain.on('window:minimize', (e) => BrowserWindow.fromWebContents(e.sender)?.minimize())
  ipcMain.on('window:close', (e) => BrowserWindow.fromWebContents(e.sender)?.close())
  ipcMain.on('window:summon', () => summon())
}
