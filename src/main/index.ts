import { app, session } from 'electron'
import { loadDotEnv } from './env'
import { setupIpc } from './ipc'
import './hands/tools'
import { flushAllStores } from './store'
import { settings } from './settings'
import { setupTray } from './tray'
import { createMain, markQuitting, setMainMode, showFloating } from './windows'

loadDotEnv()
if (!app.requestSingleInstanceLock()) app.quit()
app.on('second-instance', () => setMainMode('full'))

app.whenReady().then(() => {
  settings.init()

  // Only our own pages may use the microphone, and nothing else (no camera, geolocation, etc.).
  const ses = session.defaultSession
  const own = (url: string) => url.startsWith('file://') || (!!process.env['ELECTRON_RENDERER_URL'] && url.startsWith(process.env['ELECTRON_RENDERER_URL']))
  ses.setPermissionRequestHandler((wc, perm, cb, details) => cb(perm === 'media' && own(wc.getURL()) && (details as { mediaTypes?: string[] }).mediaTypes?.every((t) => t === 'audio') !== false))
  ses.setPermissionCheckHandler((wc, perm) => perm === 'media' && !!wc && own(wc.getURL()))

  setupIpc()
  const mode = settings.get().app.startMode
  createMain(mode)
  setupTray()
  if (mode === 'floating') showFloating()
  else if (mode === 'compact') setMainMode('compact')
})

app.on('before-quit', () => { markQuitting(); flushAllStores() })
app.on('window-all-closed', () => { /* stay in the tray */ })
app.on('activate', () => createMain())
