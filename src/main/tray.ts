import { app, globalShortcut, Menu, nativeImage, Tray } from 'electron'
import { join } from 'node:path'
import { settings } from './settings'
import { getFloating, markQuitting, setMainMode, showMain, summon, toggleFloating } from './windows'

let tray: Tray | null = null

export function setupTray(): void {
  const img = nativeImage.createFromPath(join(__dirname, '../../resources/icon.png')).resize({ width: 18, height: 18 })
  tray = new Tray(img)
  tray.setToolTip('Juno')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Talk to Juno', click: summon },
    { label: 'Open window', click: () => setMainMode('full') },
    { label: 'Compact window', click: () => setMainMode('compact') },
    { label: 'Floating Juno', type: 'checkbox', checked: false, click: toggleFloating },
    { type: 'separator' },
    { label: 'Quit Juno', click: () => { markQuitting(); app.quit() } }
  ]))
  tray.on('click', () => (getFloating()?.isVisible() ? summon() : showMain()))
  registerHotkey()
  settings.onChange(registerHotkey)
}

let current = ''
function registerHotkey(): void {
  const key = settings.get().app.hotkey
  if (key === current) return
  if (current) globalShortcut.unregister(current)
  current = ''
  try { if (key && globalShortcut.register(key, summon)) current = key } catch { /* invalid accelerator: ignore */ }
}
