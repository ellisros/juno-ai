import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { AppEntry } from './appMatch'

const run = promisify(execFile)
let cache: { at: number; apps: AppEntry[] } | null = null

/** Installed, launchable apps as the operating system itself lists them. */
export async function listApps(): Promise<AppEntry[]> {
  if (cache && Date.now() - cache.at < 5 * 60_000) return cache.apps
  let apps: AppEntry[] = []
  try {
    if (process.platform === 'win32') apps = await windowsApps()
    else if (process.platform === 'darwin') apps = await macApps()
    else apps = await linuxApps()
  } catch (err) { console.warn('[apps] could not list installed apps:', (err as Error).message) }
  if (apps.length) cache = { at: Date.now(), apps }
  return apps
}

async function windowsApps(): Promise<AppEntry[]> {
  // Start-menu apps: classic programs and Store apps alike. AppID works with shell:AppsFolder.
  const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | ConvertTo-Json -Compress'], { timeout: 20_000, maxBuffer: 8_000_000, windowsHide: true })
  const raw = JSON.parse(stdout.trim() || '[]') as { Name: string; AppID: string } | { Name: string; AppID: string }[]
  return (Array.isArray(raw) ? raw : [raw]).filter((a) => a.Name && a.AppID).map((a) => ({ name: a.Name, id: a.AppID }))
}

async function macApps(): Promise<AppEntry[]> {
  const out: AppEntry[] = []
  for (const dir of ['/Applications', '/System/Applications', '/System/Applications/Utilities', join(homedir(), 'Applications')]) {
    if (!existsSync(dir)) continue
    for (const f of await readdir(dir)) if (f.endsWith('.app')) out.push({ name: f.slice(0, -4), id: f.slice(0, -4) })
  }
  return out
}

async function linuxApps(): Promise<AppEntry[]> {
  const out: AppEntry[] = []
  for (const dir of ['/usr/share/applications', '/var/lib/flatpak/exports/share/applications', join(homedir(), '.local/share/applications')]) {
    if (!existsSync(dir)) continue
    for (const f of await readdir(dir)) {
      if (!f.endsWith('.desktop')) continue
      const txt = await readFile(join(dir, f), 'utf8').catch(() => '')
      const name = /^Name=(.+)$/m.exec(txt)?.[1]
      if (name && !/^NoDisplay=true/m.test(txt) && !/^Type=(?!Application)/m.test(txt)) out.push({ name, id: f.slice(0, -8) })
    }
  }
  return out
}

/** Start the app. Rejects with a readable message if the OS refuses; never opens an OS error dialog. */
export function launchApp(app: AppEntry): Promise<void> {
  return new Promise((resolve, reject) => {
    const [cmd, args, trustExit] =
      process.platform === 'win32' ? ['explorer.exe', [`shell:AppsFolder\\${app.id}`], false] as const // explorer.exe exits 1 even on success
      : process.platform === 'darwin' ? ['open', ['-a', app.id], true] as const
      : ['gtk-launch', [app.id], true] as const
    const p = spawn(cmd, [...args], { detached: true, stdio: 'ignore', shell: false, windowsHide: true })
    const t = setTimeout(() => { p.unref(); resolve() }, trustExit ? 2500 : 300)
    p.once('error', (e) => { clearTimeout(t); reject(new Error(`Could not start ${app.name}: ${e.message}`)) })
    p.once('exit', (code) => { if (trustExit) { clearTimeout(t); code ? reject(new Error(`${app.name} did not start (exit code ${code}).`)) : resolve() } })
  })
}
