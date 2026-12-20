import { app, BrowserWindow, screen, shell } from 'electron'
import { join } from 'node:path'
import type { WindowMode } from '@shared/types'
import { APP_ORIGIN } from './assets'
import { settings } from './settings'

const icon = join(__dirname, '../../resources/icon.png')
let main: BrowserWindow | null = null
let floating: BrowserWindow | null = null
let quitting = false
export const markQuitting = () => { quitting = true }
export const allWindows = () => [main, floating].filter((w): w is BrowserWindow => !!w && !w.isDestroyed())
export const getMain = () => main
export const getFloating = () => floating

function harden(win: BrowserWindow, mode: WindowMode): void {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    const dev = process.env['ELECTRON_RENDERER_URL']
    if (!(dev && url.startsWith(dev)) && !url.startsWith(`${APP_ORIGIN}/`)) e.preventDefault()
  })
  const dev = process.env['ELECTRON_RENDERER_URL']
  if (dev) win.loadURL(`${dev}?mode=${mode}`)
  else win.loadURL(`${APP_ORIGIN}/index.html?mode=${mode}`)
}

const webPrefs = { preload: join(__dirname, '../preload/index.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, autoplayPolicy: 'no-user-gesture-required' as const }

export function createMain(mode: WindowMode = 'full'): BrowserWindow {
  if (main && !main.isDestroyed()) return main
  main = new BrowserWindow({
    width: 1040, height: 760, minWidth: 340, minHeight: 440, show: false, frame: false, backgroundColor: '#05060b',
    title: 'Juno', icon, webPreferences: webPrefs
  })
  main.once('ready-to-show', () => { if (mode !== 'floating') main?.show() })
  main.on('close', (e) => {
    if (!quitting && settings.get().app.closeToTray) { e.preventDefault(); main?.hide() }
  })
  main.on('closed', () => { main = null })
  harden(main, 'full')
  return main
}

export function setMainMode(mode: WindowMode): void {
  const w = createMain()
  if (mode === 'floating') { w.hide(); showFloating(); return }
  w.setAlwaysOnTop(false)
  if (mode === 'compact') { w.setMinimumSize(320, 420); w.setSize(380, 620) }
  else { w.setMinimumSize(340, 440); w.setSize(1040, 760); w.center() }
  hideFloating()
  w.show(); w.focus()
  w.webContents.send('window:mode', mode)
}

export function showFloating(): void {
  if (!floating || floating.isDestroyed()) {
    const { workArea } = screen.getPrimaryDisplay()
    floating = new BrowserWindow({
      width: 300, height: 380, x: workArea.x + workArea.width - 330, y: workArea.y + workArea.height - 410,
      frame: false, transparent: true, hasShadow: false, resizable: false, skipTaskbar: true, alwaysOnTop: true,
      show: false, title: 'Juno', icon, webPreferences: webPrefs
    })
    floating.setAlwaysOnTop(true, 'floating')
    floating.on('closed', () => { floating = null })
    harden(floating, 'floating')
  }
  floating.setOpacity(settings.get().app.floatOpacity)
  floating.showInactive()
}
export function hideFloating(): void { floating?.hide() }

export function summon(): void {
  if (floating && floating.isVisible()) { floating.focus(); floating.webContents.send('window:summon'); return }
  const w = createMain()
  w.show(); w.focus(); w.webContents.send('window:summon')
}

export function toggleFloating(): void { floating?.isVisible() ? hideFloating() : showFloating() }
export function showMain(): void { const w = createMain(); w.show(); w.focus() }
export { app }
