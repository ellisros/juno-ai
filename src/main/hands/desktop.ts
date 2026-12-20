import { execFile } from 'node:child_process'
import { readFile, statfs } from 'node:fs/promises'
import { cpus, freemem, homedir, platform, release, totalmem, uptime } from 'node:os'
import { shell } from 'electron'
import { z } from 'zod'
import { registerTool } from './registry'

const sh = (cmd: string, args: string[]) => new Promise<string>((res, rej) => execFile(cmd, args, { timeout: 15_000, windowsHide: true, maxBuffer: 4_000_000 }, (e, out) => (e ? rej(e) : res(out))))
const ps = (script: string) => sh('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script])
const P = process.platform

registerTool({
  name: 'lock_screen',
  description: 'Lock the computer (the user must sign in again).',
  schema: z.object({}),
  risk: 'sensitive', defaultPermission: 'ask',
  describe: () => 'Lock the screen',
  run: async () => {
    if (P === 'win32') await sh('rundll32.exe', ['user32.dll,LockWorkStation'])
    else if (P === 'darwin') await sh('pmset', ['displaysleepnow'])
    else await sh('loginctl', ['lock-session'])
    return { output: { locked: true }, summary: 'Locked the screen' }
  }
})

const WIN_PAGES = { wifi: 'network-wifi', network: 'network', bluetooth: 'bluetooth', display: 'display', sound: 'sound', notifications: 'notifications', apps: 'appsfeatures', battery: 'batterysaver', storage: 'storagesense', privacy: 'privacy', update: 'windowsupdate', personalization: 'personalization', default_apps: 'defaultapps' } as const
registerTool({
  name: 'open_settings',
  description: 'Open a page of the computer\'s Settings app (Wi-Fi, Bluetooth, display, sound, notifications, apps, battery, storage, privacy, update, personalization, default_apps). Opens it for the user; it changes nothing itself.',
  schema: z.object({ page: z.enum(Object.keys(WIN_PAGES) as [keyof typeof WIN_PAGES, ...(keyof typeof WIN_PAGES)[]]) }),
  risk: 'safe', defaultPermission: 'allow',
  describe: (a) => `Open ${a.page.replace('_', ' ')} settings`,
  run: async (a) => {
    if (P === 'win32') await shell.openExternal(`ms-settings:${WIN_PAGES[a.page]}`)
    else if (P === 'darwin') await sh('open', ['-a', 'System Settings'])
    else await sh('gnome-control-center', [])
    return { output: { opened: a.page, note: P === 'win32' ? undefined : 'Opened the main settings app; pick the page there.' }, summary: `Opened ${a.page.replace('_', ' ')} settings` }
  }
})

registerTool({
  name: 'set_dark_mode',
  description: 'Switch the system between dark and light mode.',
  schema: z.object({ dark: z.boolean() }),
  risk: 'safe', defaultPermission: 'allow',
  describe: (a) => `Switch to ${a.dark ? 'dark' : 'light'} mode`,
  run: async (a) => {
    if (P === 'win32') for (const v of ['AppsUseLightTheme', 'SystemUsesLightTheme']) await sh('reg', ['add', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize', '/v', v, '/t', 'REG_DWORD', '/d', a.dark ? '0' : '1', '/f'])
    else if (P === 'darwin') await sh('osascript', ['-e', `tell application "System Events" to tell appearance preferences to set dark mode to ${a.dark}`])
    else await sh('gsettings', ['set', 'org.gnome.desktop.interface', 'color-scheme', a.dark ? 'prefer-dark' : 'default'])
    return { output: { dark: a.dark }, summary: `Switched to ${a.dark ? 'dark' : 'light'} mode` }
  }
})

registerTool({
  name: 'set_brightness',
  description: 'Set the screen brightness (laptop or built-in display) to a percentage. Not available on external monitors.',
  schema: z.object({ percent: z.number().int().min(1).max(100) }),
  risk: 'safe', defaultPermission: 'allow',
  describe: (a) => `Set brightness to ${a.percent}%`,
  run: async (a) => {
    if (P === 'win32') await ps(`(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods).WmiSetBrightness(1,${a.percent})`)
    else if (P === 'linux') await sh('brightnessctl', ['set', `${a.percent}%`])
    else throw new Error('Brightness control is not supported on macOS yet.')
    return { output: { percent: a.percent }, summary: `Brightness ${a.percent}%` }
  }
})

registerTool({
  name: 'system_info',
  description: 'Battery level, memory, free disk space, uptime and CPU of this computer.',
  schema: z.object({}),
  risk: 'safe', defaultPermission: 'allow',
  describe: () => 'Check system status',
  run: async () => {
    let battery: string | undefined
    try {
      if (P === 'win32') battery = `${(await ps('(Get-CimInstance Win32_Battery | Select-Object -First 1).EstimatedChargeRemaining')).trim()}%`
      else if (P === 'darwin') battery = /(\d+)%/.exec(await sh('pmset', ['-g', 'batt']))?.[0]
      else battery = `${(await readFile('/sys/class/power_supply/BAT0/capacity', 'utf8')).trim()}%`
    } catch { /* desktop PC without a battery */ }
    if (battery === '%') battery = undefined
    const disk = await statfs(homedir()).catch(() => null)
    const gb = (b: number) => +(b / 2 ** 30).toFixed(1)
    return {
      output: { os: `${platform()} ${release()}`, cpu: `${cpus().length} cores, ${cpus()[0]?.model.trim()}`, memoryGB: { total: gb(totalmem()), free: gb(freemem()) }, diskFreeGB: disk ? gb(disk.bavail * disk.bsize) : undefined, uptimeHours: +(uptime() / 3600).toFixed(1), battery: battery ?? 'no battery found' },
      summary: 'Checked system status'
    }
  }
})

// Closes the app's windows politely (it can still ask to save), never kills a process.
registerTool({
  name: 'close_app',
  description: 'Ask a running app to close (like pressing its X), e.g. "close Spotify". The app may still ask to save work. Pass the name the user said.',
  schema: z.object({ name: z.string().min(2).max(60).regex(/^[\p{L}\p{N} ._+()'&-]+$/u) }),
  risk: 'sensitive', defaultPermission: 'ask',
  describe: (a) => `Close ${a.name}`,
  alwaysLabel: (a) => `Always allow closing ${a.name}`,
  run: async (a) => {
    const q = a.name.toLowerCase()
    if (P === 'win32') {
      const rows = JSON.parse((await ps('Get-Process | Where-Object { $_.MainWindowTitle } | Select-Object Id,ProcessName,MainWindowTitle | ConvertTo-Json -Compress')).trim() || '[]') as { Id: number; ProcessName: string; MainWindowTitle: string }[] | { Id: number; ProcessName: string; MainWindowTitle: string }
      const hits = [rows].flat().filter((r) => r.Id !== process.pid && !/^(explorer|dwm|winlogon|electron|juno)$/i.test(r.ProcessName) && `${r.ProcessName} ${r.MainWindowTitle}`.toLowerCase().includes(q))
      const names = [...new Set(hits.map((h) => h.ProcessName))]
      if (!hits.length) throw new Error(`“${a.name}” does not seem to be running.`)
      if (names.length > 1) throw new Error(`“${a.name}” could mean: ${names.join(', ')}. Ask which one.`)
      await ps(`${hits.map((h) => `(Get-Process -Id ${Number(h.Id)}).CloseMainWindow() | Out-Null`).join('; ')}`)
      return { output: { closed: names[0] }, summary: `Asked ${names[0]} to close` }
    }
    if (P === 'darwin') {
      const running = (await sh('osascript', ['-e', 'tell application "System Events" to get name of (processes where background only is false)'])).split(', ').map((x) => x.trim())
      const hits = running.filter((n) => n.toLowerCase().includes(q) && n !== 'Juno')
      if (hits.length !== 1) throw new Error(hits.length ? `“${a.name}” could mean: ${hits.join(', ')}. Ask which one.` : `“${a.name}” does not seem to be running.`)
      await sh('osascript', ['-e', `tell application "${hits[0].replace(/["\\]/g, '')}" to quit`])
      return { output: { closed: hits[0] }, summary: `Asked ${hits[0]} to quit` }
    }
    const procs = [...new Set((await sh('ps', ['-u', String(process.getuid?.() ?? ''), '-o', 'comm=='])).split('\n').map((x) => x.trim()).filter(Boolean))].filter((n) => n.toLowerCase().includes(q) && !/^(juno|electron|systemd|bash|sh)$/.test(n))
    if (procs.length !== 1) throw new Error(procs.length ? `“${a.name}” could mean: ${procs.join(', ')}. Ask which one.` : `“${a.name}” does not seem to be running.`)
    await sh('pkill', ['-TERM', '-x', procs[0]])
    return { output: { closed: procs[0] }, summary: `Asked ${procs[0]} to close` }
  }
})
