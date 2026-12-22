// Browser-only stand-in for the Electron bridge, so the UI can be previewed with `vite` alone. Never bundled in production.
import { DEFAULT_SETTINGS } from '@shared/defaults'
import type { ChatEvent, Conversation, Memory, Settings } from '@shared/types'

export function installMock(): void {
  let s: Settings = structuredClone(DEFAULT_SETTINGS)
  const mode = (new URLSearchParams(location.search).get('mode') ?? 'full') as 'full' | 'compact' | 'floating'
  const convs: Conversation[] = []
  const subs: ((e: ChatEvent) => void)[] = []
  const mems: Memory[] = [{ id: '1', text: 'Prefers to be called Sam', category: 'profile', source: 'user', createdAt: Date.now(), updatedAt: Date.now() }]
  const emit = (e: object, conversationId: string) => subs.forEach((f) => f({ ...e, conversationId, originId: 1 } as ChatEvent))
  const noop = () => () => {}
  window.juno = {
    app: { info: async () => ({ version: 'dev', platform: 'browser', originId: 1, mode, micAccess: 'granted' }), requestMic: async () => 'granted' },
    updates: { status: async () => ({ state: 'unsupported' }), check: async () => ({ state: 'unsupported' }), install: async () => {}, onChange: () => () => {} },
    mcp: { status: async () => [{ name: 'github', state: 'ready', tools: 26, hasEnv: true }], restart: async () => {}, setEnv: async () => {}, onChange: () => () => {} },
    integrations: {
      status: async () => ({ spotify: { clientId: false, connected: false, redirectUri: 'http://127.0.0.1:43817/callback' }, hue: { bridgeIp: '', paired: false }, homeAssistant: { url: '', hasToken: false } }),
      spotifyConnect: async () => { throw new Error('Preview only') }, spotifyDisconnect: async () => (await window.juno.integrations.status()),
      hueFind: async () => ['192.168.1.20'], huePair: async () => { throw new Error('Press the round button on top of your Hue bridge, then try again within 30 seconds.') },
      hueForget: async () => (await window.juno.integrations.status()), haSaveToken: async () => (await window.juno.integrations.status()), haForget: async () => (await window.juno.integrations.status()),
      scanLights: async () => [{ id: 'wiz:1', name: 'WiZ light 3fa2', backend: 'wiz', on: true, brightness: 60 }]
    },
    settings: { get: async () => s, update: async (p) => { s = { ...s, ...Object.fromEntries(Object.entries(p).map(([k, v]) => [k, { ...((s as unknown as Record<string, object>)[k]), ...(v as object) }])) } as Settings; return s }, onChange: noop },
    ai: { status: async () => ({ configured: false, hasKey: false, keySource: 'none', secureStorage: true, baseUrl: '', model: '' }), saveKey: async () => ({ configured: false, hasKey: true, keySource: 'stored', secureStorage: true, baseUrl: '', model: '' }), clearKey: async () => ({ configured: false, hasKey: false, keySource: 'none', secureStorage: true, baseUrl: '', model: '' }), test: async () => ({ ok: false, message: 'Preview only' }) },
    chat: {
      list: async () => convs.map((c) => ({ id: c.id, title: c.title, updatedAt: c.updatedAt, messageCount: c.messages.length })),
      get: async (id) => convs.find((c) => c.id === id) ?? null,
      create: async () => { const c = { id: String(convs.length + 1), title: 'New conversation', createdAt: Date.now(), updatedAt: Date.now(), messages: [] }; convs.push(c); return c },
      remove: async () => {}, rename: async () => {},
      send: async (id, text) => {
        const c = convs.find((x) => x.id === id)!
        const u = { id: crypto.randomUUID(), role: 'user' as const, content: text, createdAt: Date.now() }; c.messages.push(u); emit({ type: 'message', message: u }, id)
        emit({ type: 'start', messageId: 'a' }, id)
        const reply = 'This is a browser preview, so I can’t really think. In the desktop app I answer through DeepSeek Flash.'
        for (const w of reply.split(' ')) { await new Promise((r) => setTimeout(r, 40)); emit({ type: 'delta', messageId: 'a', text: w + ' ' }, id) }
        const a = { id: 'a' + Date.now(), role: 'assistant' as const, content: reply, createdAt: Date.now() }; c.messages.push(a)
        emit({ type: 'message', message: a }, id); emit({ type: 'done' }, id)
      },
      cancel: async () => {}, onEvent: (cb) => { subs.push(cb); return () => {} }, onListChange: noop
    },
    memory: { list: async () => mems, add: async (text, category) => { const m = { id: String(Math.random()), text, category, source: 'user' as const, createdAt: Date.now(), updatedAt: Date.now() }; mems.push(m); return m }, update: async () => null, remove: async () => {}, clear: async () => {}, onChange: noop },
    hands: { tools: async () => [{ name: 'open_app', description: 'Launch an installed desktop application.', risk: 'sensitive', permission: 'ask', locked: false }, { name: 'move_to_trash', description: 'Move a file to the trash.', risk: 'destructive', permission: 'ask', locked: true }], setPermission: async () => {}, history: async () => [], clearHistory: async () => {}, confirm: async () => {}, addFolder: async () => null },
    window: { setMode: async () => {}, minimize: () => {}, close: () => {}, summon: () => {}, onMode: noop, onSummon: noop }
  }
}
