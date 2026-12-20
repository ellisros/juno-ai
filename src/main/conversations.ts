import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import type { Conversation, ConversationMeta, Message } from '@shared/types'
import { JsonStore } from './store'

const store = new JsonStore<{ conversations: Conversation[] }>('conversations.json', { conversations: [] }, true)
const emitter = new EventEmitter()
const find = (id: string) => store.get().conversations.find((c) => c.id === id)

export const conversations = {
  list(): ConversationMeta[] {
    return store.get().conversations
      .map((c) => ({ id: c.id, title: c.title, updatedAt: c.updatedAt, messageCount: c.messages.length }))
      .sort((a, b) => b.updatedAt - a.updatedAt)
  },
  get: (id: string): Conversation | null => find(id) ?? null,
  create(): Conversation {
    const now = Date.now()
    const c: Conversation = { id: randomUUID(), title: 'New conversation', createdAt: now, updatedAt: now, messages: [] }
    store.update((d) => { d.conversations.push(c) })
    emitter.emit('list')
    return c
  },
  remove(id: string): void { store.update((d) => { d.conversations = d.conversations.filter((c) => c.id !== id) }); emitter.emit('list') },
  rename(id: string, title: string): void {
    const c = find(id), t = title.trim().slice(0, 80)
    if (c && t) { store.update(() => { c.title = t }); emitter.emit('list') }
  },
  append(id: string, m: Message): void {
    const c = find(id)
    if (c) { store.update(() => { c.messages.push(m); c.updatedAt = Date.now() }); emitter.emit('list') }
  },
  /** Update a message in place (used while streaming). */
  patch(id: string, messageId: string, fn: (m: Message) => void): void {
    const m = find(id)?.messages.find((x) => x.id === messageId)
    if (m) store.update(() => fn(m))
  },
  onListChange(cb: () => void): void { emitter.on('list', cb) }
}
