import { app, Notification, shell } from 'electron'
import { EventEmitter } from 'node:events'
import electronUpdater from 'electron-updater'
import type { UpdateStatus } from '@shared/types'

const { autoUpdater } = electronUpdater
const events = new EventEmitter()
const RELEASES = 'https://github.com/ellisros/juno-ai/releases'
// macOS refuses to install unsigned updates, so there Juno only tells you and opens the download page.
const canInstall = process.platform !== 'darwin' && (process.platform !== 'linux' || !!process.env.APPIMAGE)
let status: UpdateStatus = { state: app.isPackaged ? 'idle' : 'unsupported' }
const set = (s: UpdateStatus) => { status = s; events.emit('change') }

export const updates = {
  init(): void {
    if (!app.isPackaged) return
    autoUpdater.allowPrerelease = true // every Juno release so far is a pre-release
    autoUpdater.autoDownload = canInstall
    autoUpdater.autoInstallOnAppQuit = true
    autoUpdater.logger = null
    autoUpdater.on('checking-for-update', () => set({ state: 'checking' }))
    autoUpdater.on('update-not-available', () => set({ state: 'none' }))
    autoUpdater.on('update-available', (i) => {
      set({ state: canInstall ? 'downloading' : 'available', version: i.version })
      if (!canInstall) new Notification({ title: 'A new Juno is out', body: `Version ${i.version} is ready to download.` }).on('click', () => void shell.openExternal(RELEASES)).show()
    })
    autoUpdater.on('download-progress', (p) => set({ state: 'downloading', version: status.version, percent: Math.round(p.percent) }))
    autoUpdater.on('update-downloaded', (i) => {
      set({ state: 'ready', version: i.version })
      new Notification({ title: 'Juno update ready', body: `Version ${i.version} installs when you restart Juno.` }).show()
    })
    autoUpdater.on('error', (e) => set({ state: 'error', error: e.message.split('\n')[0].slice(0, 200) }))
    setTimeout(() => void updates.check(), 15_000)
    setInterval(() => void updates.check(), 6 * 3600_000).unref()
  },
  async check(): Promise<UpdateStatus> {
    if (!app.isPackaged) return status
    if (status.state === 'downloading' || status.state === 'ready') return status
    await autoUpdater.checkForUpdates().catch(() => {}) // failures arrive through the 'error' event
    return status
  },
  install(): void {
    if (status.state === 'ready') autoUpdater.quitAndInstall()
    else void shell.openExternal(RELEASES)
  },
  status: () => status,
  onChange(cb: () => void): void { events.on('change', cb) }
}
