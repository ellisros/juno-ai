import { contextBridge, ipcRenderer } from 'electron'
import type { JunoApi } from '@shared/api'

const call = <T>(ch: string, ...a: unknown[]) => ipcRenderer.invoke(ch, ...a) as Promise<T>
const sub = <T>(ch: string) => (cb: (v: T) => void) => {
  const h = (_: unknown, v: T) => cb(v)
  ipcRenderer.on(ch, h)
  return () => ipcRenderer.removeListener(ch, h)
}

const api: JunoApi = {
  app: { info: () => call('app:info'), requestMic: () => call('app:request-mic') },
  settings: { get: () => call('settings:get'), update: (p) => call('settings:update', p), onChange: sub('settings:changed') },
  ai: { status: () => call('ai:status'), saveKey: (k) => call('ai:save-key', k), clearKey: () => call('ai:clear-key'), test: () => call('ai:test') },
  chat: {
    list: () => call('chat:list'), get: (id) => call('chat:get', id), create: () => call('chat:create'),
    remove: (id) => call('chat:remove', id), rename: (id, t) => call('chat:rename', id, t),
    send: (id, t, via) => call('chat:send', id, t, via), cancel: (id) => call('chat:cancel', id),
    onEvent: sub('chat:event'), onListChange: (cb) => sub<void>('chat:list-changed')(() => cb())
  },
  memory: {
    list: () => call('memory:list'), add: (t, c) => call('memory:add', t, c), update: (i, t, c) => call('memory:update', i, t, c),
    remove: (i) => call('memory:remove', i), clear: () => call('memory:clear'), onChange: (cb) => sub<void>('memory:changed')(() => cb())
  },
  hands: {
    tools: () => call('hands:tools'), setPermission: (t, p) => call('hands:set-permission', t, p), history: () => call('hands:history'),
    clearHistory: () => call('hands:clear-history'), confirm: (i, d) => call('hands:confirm', i, d), addFolder: () => call('hands:add-folder')
  },
  integrations: {
    status: () => call('int:status'), spotifyConnect: () => call('int:spotify-connect'), spotifyDisconnect: () => call('int:spotify-disconnect'),
    hueFind: () => call('int:hue-find'), huePair: (ip) => call('int:hue-pair', ip), hueForget: () => call('int:hue-forget'),
    haSaveToken: (u, t) => call('int:ha-save', u, t), haForget: () => call('int:ha-forget'), scanLights: () => call('int:scan-lights')
  },
  mcp: { status: () => call('mcp:status'), restart: (n) => call('mcp:restart', n), setEnv: (n, t) => call('mcp:set-env', n, t), onChange: (cb) => sub<void>('mcp:changed')(() => cb()) },
  updates: { status: () => call('updates:status'), check: () => call('updates:check'), install: () => call('updates:install'), onChange: (cb) => sub<void>('updates:changed')(() => cb()) },
  window: {
    setMode: (m) => call('window:set-mode', m), minimize: () => ipcRenderer.send('window:minimize'),
    close: () => ipcRenderer.send('window:close'), summon: () => ipcRenderer.send('window:summon'),
    onMode: sub('window:mode'), onSummon: (cb) => sub<void>('window:summon')(() => cb())
  }
}
contextBridge.exposeInMainWorld('juno', api)
