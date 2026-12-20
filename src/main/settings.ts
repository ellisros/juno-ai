import { EventEmitter } from 'node:events'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import type { DeepPartial, Settings } from '@shared/types'
import { JsonStore } from './store'

type Plain = Record<string, unknown>
const isObj = (v: unknown): v is Plain => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Merge `patch` into `base`, keeping only keys that exist in `base` and have the same type. */
export function mergeSettings<T extends Plain>(base: T, patch: Plain): T {
  const out: Plain = { ...base }
  for (const k of Object.keys(patch)) {
    if (!(k in base)) continue
    const b = base[k], p = patch[k]
    if (isObj(b) && isObj(p) && k !== 'permissions') out[k] = mergeSettings(b, p)
    else if (k === 'permissions' && isObj(p)) {
      out[k] = Object.fromEntries(Object.entries(p).filter(([, v]) => v === 'allow' || v === 'ask' || v === 'deny'))
    } else if (typeof b === typeof p && Array.isArray(b) === Array.isArray(p)) out[k] = p
  }
  return out as T
}

const store = new JsonStore<Settings>('settings.json', structuredClone(DEFAULT_SETTINGS))
const emitter = new EventEmitter()

function envDefaults(s: Settings): void {
  // Environment variables only fill blanks, so UI changes always win.
  if (!s.ai.baseUrl && process.env.JUNO_ARCHITECT_BASE_URL) s.ai.baseUrl = process.env.JUNO_ARCHITECT_BASE_URL.trim()
  if (!s.ai.model && process.env.JUNO_ARCHITECT_MODEL) s.ai.model = process.env.JUNO_ARCHITECT_MODEL.trim()
}

export const settings = {
  init(): void {
    store.update((s) => {
      Object.assign(s, mergeSettings(structuredClone(DEFAULT_SETTINGS) as unknown as Plain, s as unknown as Plain))
      // Move people still on the previous default (never a model they chose themselves) to the newer one.
      if (s.ai.model === 'deepseek-v4-flash-0731') s.ai.model = DEFAULT_SETTINGS.ai.model
      envDefaults(s)
    })
  },
  get: (): Settings => store.get(),
  update(patch: DeepPartial<Settings>): Settings {
    store.update((s) => { Object.assign(s, mergeSettings(s as unknown as Plain, patch as Plain)) })
    emitter.emit('change', store.get())
    return store.get()
  },
  onChange(cb: (s: Settings) => void): void { emitter.on('change', cb) }
}
