import { existsSync } from 'node:fs'
import { copyFile, mkdir, open, readdir, rename, stat, appendFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, extname, join } from 'node:path'
import { z } from 'zod'
import { downloadPublic } from './net'
import { isBlocked, isRunnable } from './pathGuard'
import { registerTool } from './registry'
import { allowedRoots, safePath } from './tools'

const P = z.string().min(1).max(500)

registerTool({
  name: 'make_folder',
  description: 'Create a folder (and any missing parents) inside the folders Juno may access.',
  schema: z.object({ path: P }),
  risk: 'sensitive', defaultPermission: 'ask',
  describe: (a) => `Create folder ${basename(a.path)}`,
  alwaysLabel: () => 'Always allow creating folders',
  run: async (a) => { const f = await safePath(a.path, false); await mkdir(f, { recursive: true }); return { output: { created: f }, summary: `Created folder ${basename(f)}` } }
})

registerTool({
  name: 'move_file',
  description: 'Move or rename a file or folder inside the folders Juno may access. Never overwrites: fails if the destination exists.',
  schema: z.object({ from: P, to: P }),
  risk: 'sensitive', defaultPermission: 'ask',
  describe: (a) => `Move ${basename(a.from)} to ${a.to}`,
  alwaysLabel: () => 'Always allow moving files',
  run: async (a) => {
    const from = await safePath(a.from), to = await safePath(a.to, false)
    if (existsSync(to)) throw new Error('Something already exists at the destination; Juno will not overwrite it.')
    await mkdir(dirname(to), { recursive: true })
    await rename(from, to)
    return { output: { moved: to }, summary: `Moved ${basename(from)}` }
  }
})

registerTool({
  name: 'copy_file',
  description: 'Copy a file (not a folder) inside the folders Juno may access. Never overwrites.',
  schema: z.object({ from: P, to: P }),
  risk: 'sensitive', defaultPermission: 'ask',
  describe: (a) => `Copy ${basename(a.from)} to ${a.to}`,
  alwaysLabel: () => 'Always allow copying files',
  run: async (a) => {
    const from = await safePath(a.from), to = await safePath(a.to, false)
    if (!(await stat(from)).isFile()) throw new Error('Only single files can be copied.')
    await mkdir(dirname(to), { recursive: true })
    await copyFile(from, to, 1 /* COPYFILE_EXCL */)
    return { output: { copied: to }, summary: `Copied ${basename(from)}` }
  }
})

registerTool({
  name: 'append_text_file',
  description: 'Add text to the end of an existing plain-text file.',
  schema: z.object({ path: P, content: z.string().min(1).max(50_000) }),
  risk: 'sensitive', defaultPermission: 'ask',
  describe: (a) => `Add text to ${basename(a.path)}`,
  alwaysLabel: () => 'Always allow editing text files',
  run: async (a) => {
    const f = await safePath(a.path)
    if (isRunnable(f)) throw new Error('Juno does not edit programs or scripts.')
    await appendFile(f, a.content)
    return { output: { appended: f }, summary: `Added text to ${basename(f)}` }
  }
})

registerTool({
  name: 'search_file_contents',
  description: 'Find text INSIDE files (up to 20 matches with the line) in the folders Juno may access. For names use find_files. The matching lines are sent to the AI service.',
  schema: z.object({ query: z.string().min(2).max(100), folder: z.string().max(500).optional() }),
  risk: 'sensitive', defaultPermission: 'ask',
  describe: (a) => `Search inside files for “${a.query}”`,
  alwaysLabel: () => 'Always allow searching file contents',
  run: async (a, ctx) => {
    const roots = a.folder ? [await safePath(a.folder)] : allowedRoots().filter(existsSync)
    const q = a.query.toLowerCase(), hits: { path: string; line: number; text: string }[] = []
    let visited = 0
    const walk = async (dir: string, depth: number): Promise<void> => {
      if (depth > 5 || hits.length >= 20 || visited > 5000 || ctx.signal.aborted) return
      let entries
      try { entries = await readdir(dir, { withFileTypes: true }) } catch { return }
      for (const e of entries) {
        const full = join(dir, e.name)
        if (e.name.startsWith('.') || e.name === 'node_modules' || isBlocked(full) || e.isSymbolicLink()) continue
        if (e.isDirectory()) { await walk(full, depth + 1); continue }
        if (!/\.(txt|md|markdown|json|csv|log|ya?ml|toml|ini|xml|html?|css|js|ts|tsx|jsx|py|rb|go|rs|java|c|cpp|h|cs|sh|sql|tex|rtf)$/i.test(e.name) || ++visited > 5000) continue
        try {
          if ((await stat(full)).size > 1_000_000) continue
          const fh = await open(full, 'r')
          const text = (await fh.readFile('utf8')); await fh.close()
          const lines = text.split(/\r?\n/)
          for (let i = 0; i < lines.length && hits.length < 20; i++) if (lines[i].toLowerCase().includes(q)) hits.push({ path: full, line: i + 1, text: lines[i].trim().slice(0, 160) })
        } catch { /* unreadable file: skip */ }
        if (hits.length >= 20) return
      }
    }
    for (const r of roots) await walk(r, 0)
    return { output: hits, summary: `Found “${a.query}” in ${new Set(hits.map((h) => h.path)).size} file(s)` }
  }
})

registerTool({
  name: 'download_file',
  description: 'Download a file from a public web address into the user\'s Downloads folder (max 200 MB). Never overwrites, never downloads programs or scripts, and refuses private-network addresses.',
  schema: z.object({ url: z.string().url().max(2000), filename: z.string().max(120).optional() }),
  risk: 'sensitive', defaultPermission: 'ask',
  describe: (a) => `Download ${a.filename ?? basename(new URL(a.url).pathname) ?? 'a file'} from ${new URL(a.url).hostname}`,
  alwaysLabel: () => 'Always allow downloads',
  run: async (a, ctx) => {
    const raw = a.filename ?? decodeURIComponent(basename(new URL(a.url).pathname)) ?? ''
    const name = raw.replace(/[\\/:*?"<>|\0]/g, '_').replace(/^\.+/, '').trim() || `download-${Date.now()}`
    if (isRunnable(name) || isRunnable(`x${extname(name)}`)) throw new Error('Juno does not download programs or scripts.')
    const dest = await safePath(join(homedir(), 'Downloads', name), false)
    if (existsSync(dest)) throw new Error(`${name} already exists in Downloads; pick another name.`)
    await mkdir(dirname(dest), { recursive: true })
    const r = await downloadPublic(a.url, dest, ctx.signal)
    return { output: { saved: dest, megabytes: +(r.bytes / 1e6).toFixed(2) }, summary: `Downloaded ${name} (${(r.bytes / 1e6).toFixed(1)} MB)` }
  }
})
