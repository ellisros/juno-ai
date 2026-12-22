import { app, session } from 'electron'
import { declareAppScheme, registerAppProtocol } from './appProtocol'
import { APP_ORIGIN, ISOLATION_HEADERS } from './assets'
import { loadDotEnv } from './env'
import { setupIpc } from './ipc'
import './hands/tools'
import './hands/web'
import './hands/browser'
import './hands/system'
import './hands/files'
import './hands/notes'
import './hands/info'
import './hands/desktop'
import './integrations/spotify'
import './integrations/home'
import { flushAllStores } from './store'
import { mcp } from './mcp/manager'
import { updates } from './updates'
import { settings } from './settings'
import { setupTray } from './tray'
import { createMain, markQuitting, setMainMode, showFloating } from './windows'

loadDotEnv()
declareAppScheme()
if (!app.requestSingleInstanceLock()) app.quit()
app.on('second-instance', () => setMainMode('full'))

app.whenReady().then(() => {
  settings.init()
  registerAppProtocol()

  // Only our own pages may use the microphone, and nothing else (no camera, geolocation, etc.).
  const ses = session.defaultSession
  const own = (url: string) => url.startsWith(`${APP_ORIGIN}/`) || (!!process.env['ELECTRON_RENDERER_URL'] && url.startsWith(process.env['ELECTRON_RENDERER_URL']))
  ses.setPermissionRequestHandler((wc, perm, cb, details) => cb(perm === 'media' && own(wc.getURL()) && (details as { mediaTypes?: string[] }).mediaTypes?.every((t) => t === 'audio') !== false))
  ses.setPermissionCheckHandler((wc, perm) => perm === 'media' && !!wc && own(wc.getURL()))

  // The dev server needs the same isolation headers the packaged app gets from juno://app.
  const dev = process.env['ELECTRON_RENDERER_URL']
  if (dev) ses.webRequest.onHeadersReceived((d, cb) => cb({ responseHeaders: d.url.startsWith(dev) ? { ...d.responseHeaders, ...Object.fromEntries(Object.entries(ISOLATION_HEADERS).map(([k, v]) => [k, [v]])) } : d.responseHeaders }))

  setupIpc()
  mcp.sync()
  updates.init()
  settings.onChange(() => mcp.sync())
  const mode = settings.get().app.startMode
  createMain(mode)
  setupTray()
  if (mode === 'floating') showFloating()
  else if (mode === 'compact') setMainMode('compact')
})

app.on('before-quit', () => { markQuitting(); mcp.stopAll(); flushAllStores() })
app.on('window-all-closed', () => { /* stay in the tray */ })
app.on('activate', () => createMain())
