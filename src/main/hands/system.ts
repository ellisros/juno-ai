import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { basename } from 'node:path'
import { clipboard, Notification, shell } from 'electron'
import { z } from 'zod'
import { isRunnable } from './pathGuard'
import { registerTool } from './registry'
import { JsonStore } from '../store'
import { safePath } from './tools'

const run = (cmd: string, args: string[]) => new Promise<void>((res, rej) => execFile(cmd, args, { timeout: 15_000, windowsHide: true }, (e) => (e ? rej(e) : res())))

// Windows has no CLI for volume or media keys; sending the real keys through user32 is what works without extra installs.
const WIN_KEYS = { volume_up: 0xAF, volume_down: 0xAE, mute: 0xAD, play_pause: 0xB3, next: 0xB0, previous: 0xB1 } as const
const winKeys = (vk: number, times: number) => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
  `Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public class K{[DllImport("user32.dll")]public static extern void keybd_event(byte b,byte s,uint f,UIntPtr e);}'; 1..${times} | ForEach-Object { [K]::keybd_event(${vk},0,0,[UIntPtr]::Zero); [K]::keybd_event(${vk},0,2,[UIntPtr]::Zero) }`])

registerTool({
  name: 'system_control',
  description: 'Control the computer\'s sound and whatever media is playing: set the volume to a percentage, nudge it up or down, mute/unmute, or play/pause/next/previous for the current media app. For Spotify prefer the spotify_* tools when connected.',
  schema: z.object({ action: z.enum(['set_volume', 'volume_up', 'volume_down', 'mute', 'play_pause', 'next', 'previous']), percent: z.number().int().min(0).max(100).optional() }),
  risk: 'safe', defaultPermission: 'allow',
  describe: (a) => a.action === 'set_volume' ? `Set volume to ${a.percent ?? '?'}%` : a.action.replace(/_/g, ' '),
  run: async (a) => {
    const p = process.platform
    if (a.action === 'set_volume' && a.percent === undefined) throw new Error('set_volume needs a percent.')
    if (p === 'win32') {
      if (a.action === 'set_volume') { await winKeys(WIN_KEYS.volume_down, 50); await winKeys(WIN_KEYS.volume_up, Math.round(a.percent! / 2)) } // each key press moves 2%
      else await winKeys(WIN_KEYS[a.action], a.action === 'volume_up' || a.action === 'volume_down' ? 5 : 1)
    } else if (p === 'darwin') {
      if (a.action === 'set_volume') await run('osascript', ['-e', `set volume output volume ${a.percent}`])
      else if (a.action === 'volume_up' || a.action === 'volume_down') await run('osascript', ['-e', `set volume output volume ((output volume of (get volume settings)) ${a.action === 'volume_up' ? '+' : '-'} 10)`])
      else if (a.action === 'mute') await run('osascript', ['-e', 'set volume output muted (not (output muted of (get volume settings)))'])
      else throw new Error('Media keys are not supported on macOS yet. Use the Spotify tools if Spotify is connected.')
    } else {
      const sink = '@DEFAULT_SINK@'
      if (a.action === 'set_volume') await run('pactl', ['set-sink-volume', sink, `${a.percent}%`])
      else if (a.action === 'volume_up' || a.action === 'volume_down') await run('pactl', ['set-sink-volume', sink, `${a.action === 'volume_up' ? '+' : '-'}10%`])
      else if (a.action === 'mute') await run('pactl', ['set-sink-mute', sink, 'toggle'])
      else await run('playerctl', [{ play_pause: 'play-pause', next: 'next', previous: 'previous' }[a.action]])
    }
    return { output: { done: a.action, percent: a.percent }, summary: a.action === 'set_volume' ? `Set volume to ${a.percent}%` : `Did “${a.action.replace(/_/g, ' ')}”` }
  }
})

const reminders = new JsonStore<{ items: { id: string; at: number; text: string }[] }>('reminders.json', { items: [] })
const timers = new Map<string, NodeJS.Timeout>()
function arm(r: { id: string; at: number; text: string }): void {
  const fire = () => { timers.delete(r.id); reminders.update((d) => { d.items = d.items.filter((x) => x.id !== r.id) }); new Notification({ title: 'Juno', body: Date.now() - r.at > 120_000 ? `Missed while Juno was closed: ${r.text}` : r.text }).show() }
  timers.set(r.id, setTimeout(fire, Math.min(Math.max(0, r.at - Date.now()), 2 ** 31 - 1))) // setTimeout caps at ~24 days
}
reminders.get().items.forEach(arm) // reminders survive restarts

registerTool({
  name: 'set_reminder',
  description: 'Show a desktop notification after a delay (a timer or reminder), e.g. "tea is ready" in 4 minutes, or "call mum" tomorrow at 9 (work out the minutes from the current time). Survives restarts.',
  schema: z.object({ minutes: z.number().min(0.1).max(60 * 24 * 21), text: z.string().min(1).max(200) }),
  risk: 'safe', defaultPermission: 'allow',
  describe: (a) => `Remind you in ${a.minutes} min: ${a.text}`,
  run: async (a) => {
    const r = { id: randomUUID().slice(0, 8), at: Date.now() + a.minutes * 60_000, text: a.text }
    reminders.update((d) => { d.items.push(r) }); arm(r)
    return { output: { id: r.id, at: new Date(r.at).toString() }, summary: `Reminder set for ${new Date(r.at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}` }
  }
})
registerTool({
  name: 'list_reminders',
  description: 'List the reminders and timers that have not fired yet.',
  schema: z.object({}), risk: 'safe', defaultPermission: 'allow',
  describe: () => 'List reminders',
  run: async () => ({ output: reminders.get().items.map((r) => ({ id: r.id, at: new Date(r.at).toString(), text: r.text })), summary: `${reminders.get().items.length} reminder(s) pending` })
})
registerTool({
  name: 'cancel_reminder',
  description: 'Cancel a pending reminder by id (see list_reminders).',
  schema: z.object({ id: z.string().max(20) }), risk: 'safe', defaultPermission: 'allow',
  describe: () => 'Cancel a reminder',
  run: async (a) => {
    if (!timers.has(a.id)) throw new Error('No pending reminder with that id.')
    clearTimeout(timers.get(a.id)); timers.delete(a.id); reminders.update((d) => { d.items = d.items.filter((x) => x.id !== a.id) })
    return { output: { cancelled: a.id }, summary: 'Cancelled the reminder' }
  }
})

registerTool({
  name: 'read_clipboard',
  description: 'Read the text currently on the user\'s clipboard. The user is asked first because it is sent to the AI service.',
  schema: z.object({}),
  risk: 'sensitive', defaultPermission: 'ask',
  describe: () => 'Read your clipboard',
  alwaysLabel: () => 'Always allow reading the clipboard',
  run: async () => ({ output: { text: clipboard.readText().slice(0, 8000) }, summary: 'Read the clipboard' })
})

registerTool({
  name: 'open_file',
  description: 'Open a file or folder with its default app (a PDF in the PDF viewer, a folder in the file manager). Only inside the folders Juno may access.',
  schema: z.object({ path: z.string().max(500) }),
  risk: 'sensitive', defaultPermission: 'ask',
  describe: (a) => `Open ${basename(a.path)}`,
  alwaysLabel: () => 'Always allow opening files',
  run: async (a) => {
    const f = await safePath(a.path)
    if (isRunnable(f)) throw new Error('Juno does not open programs or scripts; it only opens documents and folders.')
    const err = await shell.openPath(f)
    if (err) throw new Error(err)
    return { output: { opened: f }, summary: `Opened ${basename(f)}` }
  }
})
