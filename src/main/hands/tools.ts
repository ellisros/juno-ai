import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, realpath, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { clipboard, shell } from 'electron'
import { z } from 'zod'
import type { Settings } from '@shared/types'
import { memory } from '../memory/memory'
import { settings } from '../settings'
import { launchApp, listApps } from './apps'
import { matchApp } from './appMatch'
import { guardPath, isBlocked } from './pathGuard'
import { registerTool } from './registry'

export function allowedRoots(s: Settings = settings.get()): string[] {
  const h = homedir()
  const defaults = ['Documents', 'Downloads', 'Desktop'].map((d) => join(h, d))
  return [...new Set([...defaults, ...s.hands.folders])]
}
/** Resolve + follow symlinks so a link inside an allowed folder cannot lead outside it. */
export async function safePath(input: string, mustExist = true): Promise<string> {
  const roots = allowedRoots()
  const abs = guardPath(input, roots)
  if (!existsSync(abs)) {
    if (mustExist) throw new Error('That path does not exist.')
    return abs
  }
  return guardPath(await realpath(abs), [...roots, ...(await Promise.all(roots.filter(existsSync).map((r) => realpath(r))))])
}


registerTool({
  name: 'current_time',
  description: 'Get the current date and time, here or in another time zone (IANA name such as "Asia/Tokyo" or "America/New_York").',
  schema: z.object({ timezone: z.string().max(60).optional() }),
  risk: 'safe', defaultPermission: 'allow',
  describe: (a) => (a.timezone ? `Check the time in ${a.timezone}` : 'Check the time'),
  run: async (a) => {
    const now = new Date()
    if (!a.timezone) return { output: { iso: now.toISOString(), local: now.toString() }, summary: 'Checked the time' }
    try { return { output: { timezone: a.timezone, time: now.toLocaleString('en-GB', { timeZone: a.timezone, dateStyle: 'full', timeStyle: 'long' }) }, summary: `Checked the time in ${a.timezone}` } }
    catch { throw new Error(`“${a.timezone}” is not a time zone name. Use one like Europe/London.`) }
  }
})

registerTool({
  name: 'open_url',
  description: 'Open a website (http or https) in the user\'s default browser.',
  schema: z.object({ url: z.string().url().max(2000) }),
  risk: 'safe', defaultPermission: 'allow',
  describe: (a) => `Open ${new URL(a.url).hostname}`,
  run: async (a) => {
    const u = new URL(a.url)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('Only http and https links can be opened.')
    await shell.openExternal(u.toString())
    return { output: { opened: u.toString() }, summary: `Opened ${u.hostname}` }
  }
})

registerTool({
  name: 'open_app',
  description: 'Launch an installed desktop application. Pass the name the user said, such as "Spotify", "Notes" or "Calculator"; Juno matches it against the apps actually installed. If it reports several matches, ask the user which one they mean and call again with the exact name.',
  schema: z.object({ name: z.string().min(1).max(80).regex(/^[\p{L}\p{N} ._+()'&-]+$/u, 'letters, numbers, spaces and . _ + ( ) - only') }),
  risk: 'sensitive', defaultPermission: 'ask',
  describe: (a) => `Open ${a.name}`,
  preapproved: (a, s) => s.hands.allowedApps.some((x) => x.toLowerCase() === a.name.toLowerCase()),
  alwaysLabel: (a) => `Always allow opening ${a.name}`,
  onAlways: (a) => settings.update({ hands: { allowedApps: [...new Set([...settings.get().hands.allowedApps, a.name])] } }),
  run: async (a) => {
    const apps = await listApps()
    if (!apps.length) throw new Error("Juno couldn't read the list of installed apps on this computer.")
    const m = matchApp(a.name, apps)
    if (m.kind === 'ambiguous') throw new Error(`“${a.name}” could mean: ${m.options.map((o) => o.name).join(', ')}. Ask the user which one.`)
    if (m.kind === 'none') throw new Error(`No installed app matches “${a.name}”.${m.suggestions.length ? ` Closest: ${m.suggestions.map((o) => o.name).join(', ')}.` : ''}`)
    await launchApp(m.app)
    return { output: { launched: m.app.name }, summary: `Opened ${m.app.name}` }
  }
})

registerTool({
  name: 'find_files',
  description: 'Search file and folder NAMES (not contents) in the folders Juno may access. Returns up to 25 matches.',
  schema: z.object({ query: z.string().min(1).max(100), folder: z.string().max(500).optional() }),
  risk: 'safe', defaultPermission: 'allow',
  describe: (a) => `Search files for “${a.query}”`,
  run: async (a, ctx) => {
    const roots = a.folder ? [await safePath(a.folder)] : allowedRoots().filter(existsSync)
    const q = a.query.toLowerCase(), hits: string[] = []
    let visited = 0
    const walk = async (dir: string, depth: number): Promise<void> => {
      if (depth > 6 || hits.length >= 25 || visited > 20000 || ctx.signal.aborted) return
      let entries
      try { entries = await readdir(dir, { withFileTypes: true }) } catch { return }
      for (const e of entries) {
        if (e.name.startsWith('.') || e.name === 'node_modules' || isBlocked(join(dir, e.name))) continue
        visited++
        const full = join(dir, e.name)
        if (e.name.toLowerCase().includes(q)) hits.push(e.isDirectory() ? `${full}/` : full)
        if (e.isDirectory() && !e.isSymbolicLink()) await walk(full, depth + 1)
        if (hits.length >= 25) return
      }
    }
    for (const r of roots) await walk(r, 0)
    return { output: { matches: hits, truncated: hits.length >= 25 }, summary: `Found ${hits.length} match${hits.length === 1 ? '' : 'es'} for “${a.query}”` }
  }
})

registerTool({
  name: 'list_directory',
  description: 'List the files and folders inside a folder (up to 100 entries).',
  schema: z.object({ path: z.string().max(500) }),
  risk: 'safe', defaultPermission: 'allow',
  describe: (a) => `List ${basename(a.path) || a.path}`,
  run: async (a) => {
    const dir = await safePath(a.path)
    const entries = (await readdir(dir, { withFileTypes: true })).filter((e) => !e.name.startsWith('.')).slice(0, 100)
    return { output: entries.map((e) => (e.isDirectory() ? `${e.name}/` : e.name)), summary: `Listed ${basename(dir)}` }
  }
})

registerTool({
  name: 'read_text_file',
  description: 'Read the beginning (up to 20 KB) of a plain-text file. The user is asked first because the content is sent to the AI service.',
  schema: z.object({ path: z.string().max(500) }),
  risk: 'sensitive', defaultPermission: 'ask',
  describe: (a) => `Read ${basename(a.path)}`,
  alwaysLabel: () => 'Always allow reading files',
  run: async (a) => {
    const f = await safePath(a.path)
    if (!(await stat(f)).isFile()) throw new Error('That is not a file.')
    const buf = await readFile(f)
    if (buf.subarray(0, 4096).includes(0)) throw new Error('That looks like a binary file.')
    return { output: { path: f, content: buf.subarray(0, 20_000).toString('utf8'), truncated: buf.length > 20_000 }, summary: `Read ${basename(f)}` }
  }
})

registerTool({
  name: 'reveal_in_folder',
  description: 'Show a file or folder in the system file manager.',
  schema: z.object({ path: z.string().max(500) }),
  risk: 'safe', defaultPermission: 'allow',
  describe: (a) => `Show ${basename(a.path)} in folder`,
  run: async (a) => { const f = await safePath(a.path); shell.showItemInFolder(f); return { output: { revealed: f }, summary: `Showed ${basename(f)}` } }
})

registerTool({
  name: 'create_text_file',
  description: 'Create a NEW text file (never overwrites an existing file).',
  schema: z.object({ path: z.string().max(500), content: z.string().max(100_000) }),
  risk: 'sensitive', defaultPermission: 'ask',
  describe: (a) => `Create ${basename(a.path)} in ${basename(dirname(a.path)) || 'folder'}`,
  alwaysLabel: () => 'Always allow creating files',
  run: async (a) => {
    const f = await safePath(a.path, false)
    if (existsSync(f)) throw new Error('A file with that name already exists; Juno will not overwrite it.')
    await mkdir(dirname(f), { recursive: true })
    await writeFile(f, a.content, { flag: 'wx' })
    return { output: { created: f }, summary: `Created ${basename(f)}` }
  }
})

registerTool({
  name: 'move_to_trash',
  description: 'Move a file or folder to the system trash. Always requires the user\'s explicit confirmation.',
  schema: z.object({ path: z.string().max(500) }),
  risk: 'destructive', defaultPermission: 'ask',
  describe: (a) => `Move “${basename(a.path)}” to the trash`,
  run: async (a) => { const f = await safePath(a.path); await shell.trashItem(f); return { output: { trashed: f }, summary: `Moved ${basename(f)} to the trash` } }
})

registerTool({
  name: 'copy_to_clipboard',
  description: 'Put text on the user\'s clipboard.',
  schema: z.object({ text: z.string().max(20_000) }),
  risk: 'safe', defaultPermission: 'allow',
  describe: () => 'Copy text to the clipboard',
  run: async (a) => { clipboard.writeText(a.text); return { output: { copied: true }, summary: 'Copied to the clipboard' } }
})

// ── Memory tools: the model proposes, saveMode decides whether the user is asked. ──
const memAvail = (s: Settings) => s.memory.enabled && s.memory.saveMode !== 'off'
const memAuto = (_: unknown, s: Settings) => s.memory.saveMode === 'auto'
const CAT = z.enum(['profile', 'preference', 'project', 'app', 'instruction', 'other'])

registerTool({
  name: 'remember',
  description: 'Save one durable fact about the user (name, preferences, projects, standing instructions). Only for information the user would want remembered long-term; never passwords, payment or health details.',
  schema: z.object({ text: z.string().min(3).max(300), category: CAT }),
  risk: 'sensitive', defaultPermission: 'ask', available: memAvail, preapproved: memAuto,
  describe: (a) => `Remember: “${a.text}”`,
  run: async (a) => {
    const m = memory.add(a.text, a.category, 'juno')
    if (!m) throw new Error('Nothing to save.')
    return { output: { id: m.id, saved: m.text }, summary: `Remembered “${m.text}”` }
  }
})
registerTool({
  name: 'update_memory',
  description: 'Replace the text of an existing memory (use the id shown in the memory list).',
  schema: z.object({ id: z.string().max(80), text: z.string().min(3).max(300) }),
  risk: 'sensitive', defaultPermission: 'ask', available: memAvail, preapproved: memAuto,
  describe: (a) => `Update a memory to: “${a.text}”`,
  run: async (a) => {
    const old = memory.list().find((m) => m.id === a.id)
    const m = old && memory.update(a.id, a.text, old.category)
    if (!m) throw new Error('No memory with that id.')
    return { output: { updated: m.text }, summary: `Updated memory “${m.text}”` }
  }
})
registerTool({
  name: 'forget',
  description: 'Delete a memory by id when the user asks you to forget something.',
  schema: z.object({ id: z.string().max(80) }),
  risk: 'sensitive', defaultPermission: 'ask', available: memAvail,
  describe: (a) => `Forget “${memory.list().find((m) => m.id === a.id)?.text ?? 'a memory'}”`,
  run: async (a) => {
    const text = memory.list().find((m) => m.id === a.id)?.text
    if (!memory.remove(a.id)) throw new Error('No memory with that id.')
    return { output: { forgotten: true }, summary: `Forgot “${text}”` }
  }
})
