import { mkdir, readdir, readFile, stat, writeFile, appendFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { JsonStore } from '../store'
import { registerTool } from './registry'

// Notes are plain markdown files in Documents/Juno Notes, so they are yours: open them in any editor or Obsidian.
const DIR = join(homedir(), 'Documents', 'Juno Notes')
const slug = (t: string) => t.replace(/[^\p{L}\p{N} _-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 60)
const file = (title: string) => { const s = slug(title); if (!s) throw new Error('That title has no usable characters.'); return join(DIR, `${s}.md`) }
const exists = (f: string) => stat(f).then(() => true, () => false)

registerTool({
  name: 'notes_save',
  description: 'Save a note (markdown file in Documents/Juno Notes). If a note with this title exists the text is added to the end. Use for "take a note", ideas, lists, meeting notes.',
  schema: z.object({ title: z.string().min(1).max(80), content: z.string().min(1).max(50_000) }),
  risk: 'safe', defaultPermission: 'allow',
  describe: (a) => `Save note “${a.title}”`,
  run: async (a) => {
    await mkdir(DIR, { recursive: true })
    const f = file(a.title), had = await exists(f)
    if (had) await appendFile(f, `\n\n${a.content}\n`); else await writeFile(f, `# ${slug(a.title)}\n\n${a.content}\n`, { flag: 'wx' })
    return { output: { note: slug(a.title), appended: had }, summary: `${had ? 'Added to' : 'Saved'} note “${slug(a.title)}”` }
  }
})
registerTool({
  name: 'notes_list',
  description: 'List saved notes, newest first. With a query, only notes whose title or text contains it.',
  schema: z.object({ query: z.string().max(80).optional() }),
  risk: 'safe', defaultPermission: 'allow',
  describe: (a) => (a.query ? `Search notes for “${a.query}”` : 'List notes'),
  run: async (a) => {
    const names = (await readdir(DIR).catch(() => [] as string[])).filter((n) => n.endsWith('.md'))
    const rows = await Promise.all(names.map(async (n) => ({ title: n.slice(0, -3), at: (await stat(join(DIR, n))).mtimeMs, text: a.query ? (await readFile(join(DIR, n), 'utf8')).toLowerCase() : '' })))
    const q = a.query?.toLowerCase()
    const hits = rows.filter((r) => !q || r.title.toLowerCase().includes(q) || r.text.includes(q)).sort((x, y) => y.at - x.at).slice(0, 50)
    return { output: hits.map((h) => ({ title: h.title, modified: new Date(h.at).toDateString() })), summary: `${hits.length} note(s)` }
  }
})
registerTool({
  name: 'notes_read',
  description: 'Read a saved note by its exact title (see notes_list).',
  schema: z.object({ title: z.string().min(1).max(80) }),
  risk: 'safe', defaultPermission: 'allow',
  describe: (a) => `Read note “${a.title}”`,
  run: async (a) => {
    const f = file(a.title)
    if (!(await exists(f))) throw new Error('No note with that title.')
    return { output: { title: slug(a.title), content: (await readFile(f, 'utf8')).slice(0, 20_000) }, summary: `Read note “${slug(a.title)}”` }
  }
})

const todos = new JsonStore<{ items: { id: string; text: string; done: boolean; at: number }[] }>('todos.json', { items: [] })
registerTool({
  name: 'todo',
  description: 'The user\'s to-do list. action add (text), list, done (id or part of the text), remove (id or part of the text).',
  schema: z.object({ action: z.enum(['add', 'list', 'done', 'remove']), text: z.string().max(200).optional(), id: z.string().max(20).optional() }),
  risk: 'safe', defaultPermission: 'allow',
  describe: (a) => `To-do: ${a.action}${a.text ? ` “${a.text}”` : ''}`,
  run: async (a) => {
    const find = () => {
      const q = (a.id ?? a.text ?? '').toLowerCase()
      const hits = todos.get().items.filter((t) => t.id === q || (q && t.text.toLowerCase().includes(q)))
      if (hits.length !== 1) throw new Error(hits.length ? `That matches ${hits.length} items; say which.` : 'No such item on the list.')
      return hits[0]
    }
    if (a.action === 'add') {
      if (!a.text) throw new Error('add needs text.')
      const t = { id: randomUUID().slice(0, 6), text: a.text, done: false, at: Date.now() }
      todos.update((d) => { d.items.push(t) })
      return { output: t, summary: `Added “${a.text}” to your list` }
    }
    if (a.action === 'list') { const open = todos.get().items; return { output: open.map((t) => ({ id: t.id, text: t.text, done: t.done })), summary: `${open.filter((t) => !t.done).length} open item(s)` } }
    const t = find()
    todos.update((d) => { if (a.action === 'done') d.items.find((x) => x.id === t.id)!.done = true; else d.items = d.items.filter((x) => x.id !== t.id) })
    return { output: { id: t.id }, summary: `${a.action === 'done' ? 'Ticked off' : 'Removed'} “${t.text}”` }
  }
})
