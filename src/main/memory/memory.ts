import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import type { Memory, MemoryCategory } from '@shared/types'
import { JsonStore } from '../store'
import { rankMemories } from './rank'

const store = new JsonStore<{ memories: Memory[] }>('memory.json', { memories: [] }, true)
const emitter = new EventEmitter()
const CATS: MemoryCategory[] = ['profile', 'preference', 'project', 'app', 'instruction', 'other']
const clean = (t: string) => t.trim().replace(/\s+/g, ' ').slice(0, 500)
const cat = (c: string): MemoryCategory => (CATS.includes(c as MemoryCategory) ? (c as MemoryCategory) : 'other')
const changed = () => emitter.emit('change')

export const memory = {
  list: (): Memory[] => [...store.get().memories].sort((a, b) => b.updatedAt - a.updatedAt),
  add(text: string, category: string, source: Memory['source']): Memory | null {
    const t = clean(text)
    if (!t) return null
    const dupe = store.get().memories.find((m) => m.text.toLowerCase() === t.toLowerCase())
    if (dupe) return dupe
    const now = Date.now()
    const m: Memory = { id: randomUUID(), text: t, category: cat(category), source, createdAt: now, updatedAt: now }
    store.update((d) => { d.memories.push(m) })
    changed()
    return m
  },
  update(id: string, text: string, category: string): Memory | null {
    const m = store.get().memories.find((x) => x.id === id)
    const t = clean(text)
    if (!m || !t) return null
    store.update(() => { m.text = t; m.category = cat(category); m.updatedAt = Date.now() })
    changed()
    return m
  },
  remove(id: string): boolean {
    const before = store.get().memories.length
    store.update((d) => { d.memories = d.memories.filter((m) => m.id !== id) })
    const removed = store.get().memories.length < before
    if (removed) changed()
    return removed
  },
  clear(): void { store.update((d) => { d.memories = [] }); changed() },
  relevant: (query: string, limit: number): Memory[] => rankMemories(store.get().memories, query, limit),
  onChange(cb: () => void): void { emitter.on('change', cb) }
}
